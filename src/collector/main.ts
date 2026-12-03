import { writeFile } from "node:fs/promises";
import { BlizzardClient } from "@/lib/blizzard";
import { createSql } from "@/lib/db";
import { collectorEnv } from "@/lib/env";
import { RateLimiter } from "@/lib/limiter";
import type { Ctx } from "./context";
import { ensureFactionEmblems, ensureNamedIcons } from "./emblems";
import { syncAchievementCatalog } from "./jobs/achievements";
import { syncCurrentBoards, syncPastSeasons } from "./jobs/boards";
import { syncMythicPlus } from "./jobs/mplus";
import { cleanup } from "./jobs/cleanup";
import { syncCutoffs } from "./jobs/cutoffs";
import { syncGameData } from "./jobs/gameData";
import { profileBatch } from "./jobs/profiles";
import { syncSeasons } from "./jobs/seasons";
import { processSnapshotRequests } from "./jobs/snapshots";
import { syncTalentTrees } from "./jobs/talentTrees";
import { migrate } from "./migrate";

/**
 * The collector: one long-running process that keeps the database in step with Blizzard.
 * Scheduled jobs run in a fixed order whenever they are due (game data before seasons before
 * boards). After a leaderboard refresh, players who just appeared and whose class can't be
 * told from a spec board get their profile read, once.
 */

type Job = { name: string; everyMs: number; run: (ctx: Ctx) => Promise<string> };

const HOUR = 3_600_000;
const RETRY_FAILED_MS = 5 * 60_000;

function log(message: string) {
  console.log(`${new Date().toISOString()} ${message}`);
}

async function main() {
  const env = collectorEnv();
  const sql = createSql(env.DATABASE_URL, { max: 6, prepare: false });
  let stopping = false;
  let wake: (() => void) | null = null;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    log("stopping after the current step");
    wake?.();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);

  const applied = await withRetry(() => migrate(sql), "database not ready");
  log(applied.length ? `migrations applied: ${applied.join(", ")}` : "database schema up to date");
  // Faction emblems before the site starts showing them.
  await ensureFactionEmblems(sql).catch((err: Error) => log(`faction emblems: ${err.message}`));
  await ensureNamedIcons(sql).catch((err: Error) => log(`race icons: ${err.message}`));
  await writeFile(env.READY_FILE, new Date().toISOString());

  const limiter = new RateLimiter({ perSecond: env.API_MAX_PER_SECOND, perHour: env.API_MAX_PER_HOUR });
  const api = new BlizzardClient({ clientId: env.BLIZZARD_CLIENT_ID, clientSecret: env.BLIZZARD_CLIENT_SECRET, limiter, log });
  const profileLimiter = new RateLimiter({ perSecond: env.PROFILE_PER_SECOND, perHour: Math.ceil(env.PROFILE_PER_SECOND * 3600) });
  const snapshotLimiter = new RateLimiter({ perSecond: 20, perHour: env.SNAPSHOT_PER_HOUR });
  const ctx: Ctx = { sql, api, env, profileLimiter, snapshotLimiter, log, stopping: () => stopping };

  const jobs: Job[] = [
    // Both are a single request a day unless Blizzard shipped a patch.
    { name: "game-data", everyMs: 24 * HOUR, run: syncGameData },
    { name: "seasons", everyMs: HOUR, run: syncSeasons },
    { name: "boards", everyMs: env.BOARD_INTERVAL_MINUTES * 60_000, run: syncCurrentBoards },
    { name: "cutoffs", everyMs: HOUR, run: syncCutoffs },
    { name: "talent-trees", everyMs: 24 * HOUR, run: syncTalentTrees },
    { name: "achievements", everyMs: 24 * HOUR, run: syncAchievementCatalog },
    { name: "past-seasons", everyMs: 6 * HOUR, run: syncPastSeasons },
    { name: "cleanup", everyMs: 24 * HOUR, run: cleanup },
    { name: "mplus", everyMs: 15 * 60_000, run: syncMythicPlus },
  ];
  log(`collecting ${env.GAMES.join("+")} in ${env.REGIONS.join("+")}; boards every ${env.BOARD_INTERVAL_MINUTES} min`);

  const isDue = async (job: Job) => {
    const [row] = await sql<{ last_run_at: Date | null; last_ok_at: Date | null }[]>`
      SELECT last_run_at, last_ok_at FROM collector_jobs WHERE job = ${job.name}`;
    if (!row?.last_run_at) return true;
    const failed = !row.last_ok_at || row.last_ok_at < row.last_run_at;
    return Date.now() - row.last_run_at.getTime() >= (failed ? Math.min(job.everyMs, RETRY_FAILED_MS) : job.everyMs);
  };

  const runJob = async (job: Job) => {
    const started = Date.now();
    const requestsBefore = api.requests;
    await sql`
      INSERT INTO collector_jobs (job, last_run_at) VALUES (${job.name}, now())
      ON CONFLICT (job) DO UPDATE SET last_run_at = now()`;
    try {
      const summary = await job.run(ctx);
      const ms = Date.now() - started;
      await sql`
        UPDATE collector_jobs SET last_ok_at = now(), last_error = NULL, last_summary = ${summary}, duration_ms = ${ms}
        WHERE job = ${job.name}`;
      log(`${job.name} done in ${(ms / 1000).toFixed(1)}s, ${api.requests - requestsBefore} requests: ${summary}`);
    } catch (err) {
      const message = (err as Error).message;
      await sql`UPDATE collector_jobs SET last_error = ${message}, duration_ms = ${Date.now() - started} WHERE job = ${job.name}`;
      log(`${job.name} failed: ${message}`);
    }
  };

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  // Character pages queue snapshot requests; they're served alongside everything else, woken
  // by NOTIFY so a page usually has its data within a couple of seconds.
  const snapshotWake: { fn: (() => void) | null } = { fn: null };
  await sql.listen("character_requests", () => snapshotWake.fn?.());
  const snapshotLoop = (async () => {
    let done = 0;
    let since = Date.now();
    while (!stopping) {
      let served = 0;
      try {
        served = await processSnapshotRequests(ctx);
      } catch (err) {
        log(`snapshots failed: ${(err as Error).message}`);
      }
      done += served;
      if (done && Date.now() - since > 5 * 60_000) {
        log(`snapshots: ${done} characters in the last ${Math.round((Date.now() - since) / 60_000)} min`);
        done = 0;
        since = Date.now();
      }
      if (!served) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 15_000);
          snapshotWake.fn = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        snapshotWake.fn = null;
      }
    }
  })();

  // New players only appear when a leaderboard refresh runs, so that's the only time to look for
  // unknown classes (and once at startup, to finish a backfill a restart interrupted).
  let checkProfiles = true;
  let profilesDone = 0;
  while (!stopping) {
    for (const job of jobs) {
      if (stopping) break;
      if (await isDue(job)) {
        await runJob(job);
        if (job.name === "boards") checkProfiles = true;
      }
    }

    // Profile reads until the next scheduled job is due or nothing is left to read.
    while (checkProfiles && !stopping && !(await anyDue(jobs, isDue))) {
      let processed = 0;
      try {
        processed = await profileBatch(ctx);
      } catch (err) {
        log(`profiles failed: ${(err as Error).message}`);
        break;
      }
      profilesDone += processed;
      if (!processed) {
        checkProfiles = false;
        if (profilesDone) {
          log(`profiles: ${profilesDone} read (${limiter.usedThisHour()} API requests this hour)`);
          await sql`
            INSERT INTO collector_jobs (job, last_run_at, last_ok_at, last_summary)
            VALUES ('profiles', now(), now(), ${`${profilesDone} profiles read after the last refresh`})
            ON CONFLICT (job) DO UPDATE SET last_run_at = now(), last_ok_at = now(), last_summary = EXCLUDED.last_summary`;
          profilesDone = 0;
        }
      }
    }
    if (!stopping) await sleep(30_000);
  }

  snapshotWake.fn?.();
  await snapshotLoop;
  await sql.end({ timeout: 5 });
  log("stopped");
}

/** Retries a startup step while Postgres is still starting or restarting (up to ~2 minutes). */
async function withRetry<T>(step: () => Promise<T>, what: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await step();
    } catch (err) {
      const code = (err as { code?: string }).code;
      const transient = code === "57P03" || code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "CONNECT_TIMEOUT";
      if (!transient || attempt >= 60) throw err;
      if (attempt === 1) log(`${what} (${code}), retrying`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

async function anyDue(jobs: Job[], isDue: (job: Job) => Promise<boolean>) {
  for (const job of jobs) if (await isDue(job)) return true;
  return false;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
