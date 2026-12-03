import type { BlizzardClient } from "@/lib/blizzard";
import type { Sql } from "@/lib/db";
import type { CollectorEnv } from "@/lib/env";
import type { RateLimiter } from "@/lib/limiter";

export type Ctx = {
  sql: Sql;
  api: BlizzardClient;
  env: CollectorEnv;
  /** Extra pacing for profile reads (on top of the client's global limiter). */
  profileLimiter: RateLimiter;
  /** Budget for character snapshots requested by pages. */
  snapshotLimiter: RateLimiter;
  log: (message: string) => void;
  /** Set when the process is asked to stop; long jobs check it between steps. */
  stopping: () => boolean;
};

/** Runs `work` over `items` with at most `limit` in flight. */
export async function pool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>, stop?: () => boolean) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !stop?.()) {
      const item = items[next++]!;
      await work(item);
    }
  });
  await Promise.all(runners);
}

/** Splits rows into chunks small enough for Postgres' 65,535 bind-parameter limit. */
export function chunks<T>(rows: readonly T[], size = 2000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
