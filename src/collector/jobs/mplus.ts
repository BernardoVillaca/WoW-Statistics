import type {
  AchievementDetail,
  AchievementIndex,
  ConnectedRealmIndex,
  MythicLeaderboard,
  MythicLeaderboardIndex,
  MythicProfileSeason,
  MythicSeason,
  MythicSeasonIndex,
} from "@/lib/blizzard";
import { achievementRating, bestRuns, keystoneAchievementPattern, profileBests, recentRunMembers, titlePosition, type BestRun, type RunCharacter } from "@/lib/mplus";
import type { Region } from "@/lib/wow";
import { chunks, pool, type Ctx } from "../context";

/** One run of the job crawls for at most this long, so the PvP refresh never waits behind it. */
const TIME_BUDGET_MS = 5 * 60_000;
/** The current week's boards are re-read this often. */
const CURRENT_WEEK_EVERY_MS = 55 * 60_000;
/** The top of each region's ladder is confirmed from players' own profiles, daily. */
const PROFILE_TOP = 1000;
const PROFILE_EVERY_HOURS = 24;
/** Runs that finished this recently are kept member by member, for the Activity page. */
export const RUNS_KEPT_DAYS = 8;

type Board = { connectedRealm: number; dungeon: number; period: number };
type StoredBoard = { connected_realm: number; dungeon: number; period: number; last_modified: string | null; synced_at: Date; final: boolean };

/**
 * Mythic+ ladder for every configured region (Retail): reads each connected realm's weekly board
 * per dungeon, keeps every character's best run per dungeon, and rebuilds ratings and cutoffs.
 * The first runs backfill the season (newest weeks first); after that only the current week is
 * re-read (hourly) and each finished week once more after the reset. Unchanged boards cost a 304.
 */
export async function syncMythicPlus(ctx: Ctx): Promise<string> {
  if (!ctx.env.GAMES.includes("retail")) return "Retail not collected";
  const lines: string[] = [];
  // Each region gets its share of the run, so one region's backfill never starves the other.
  const share = TIME_BUDGET_MS / ctx.env.REGIONS.length;
  for (const region of ctx.env.REGIONS) {
    if (ctx.stopping()) break;
    lines.push(`${region}: ${await syncRegion(ctx, region, Date.now() + share)}`);
  }
  return lines.join("; ");
}

async function syncRegion(ctx: Ctx, region: Region, deadline: number): Promise<string> {
  const get = async <T>(path: string, kind: "dynamic" | "static" = "dynamic", ifModifiedSince?: string | null) => {
    await ctx.profileLimiter.take();
    return ctx.api.get<T>(region, path, { kind, game: "retail" }, { ifModifiedSince });
  };

  const index = await get<MythicSeasonIndex>("/data/wow/mythic-keystone/season/index");
  const seasonId = index.data?.current_season?.id;
  if (!seasonId) return "no current season";
  const season = (await get<MythicSeason>(`/data/wow/mythic-keystone/season/${seasonId}`)).data;
  const periods = (season?.periods ?? []).map((p) => p.id).sort((a, b) => b - a);
  await ctx.sql`UPDATE mplus_seasons SET is_current = false WHERE region = ${region} AND id <> ${seasonId}`;
  await ctx.sql`
    INSERT INTO mplus_seasons (region, id, name, starts_at, is_current, periods)
    VALUES (${region}, ${seasonId}, ${season?.season_name ?? null},
      ${season?.start_timestamp ? new Date(season.start_timestamp) : null}, true, ${periods})
    ON CONFLICT (region, id) DO UPDATE SET name = EXCLUDED.name, starts_at = EXCLUDED.starts_at,
      is_current = true, periods = EXCLUDED.periods`;
  if (!periods.length) return `season ${seasonId}: no weeks yet`;
  await syncAchievementLines(ctx, region, seasonId, season?.season_name ?? null);

  const realms = (await get<ConnectedRealmIndex>("/data/wow/connected-realm/index")).data?.connected_realms ?? [];
  const realmIds = realms.map((r) => Number(/connected-realm\/(\d+)/.exec(r.href)?.[1])).filter((id) => id > 0);
  if (!realmIds.length) return "no connected realms";
  const dungeonIndex = (await get<MythicLeaderboardIndex>(`/data/wow/connected-realm/${realmIds[0]}/mythic-leaderboard/index`)).data;
  const dungeons = dungeonIndex?.current_leaderboards ?? [];
  if (!dungeons.length) return "no dungeons";
  await ctx.sql`
    INSERT INTO mplus_dungeons ${ctx.sql(dungeons.map((d) => ({ id: d.id, name: d.name })))}
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`;

  // What's left to read: never-read boards, the current week (hourly) and finished weeks not
  // yet read after their reset. Current week first, then newest to oldest.
  const stored = await ctx.sql<StoredBoard[]>`
    SELECT connected_realm, dungeon, period, last_modified, synced_at, final FROM mplus_boards
    WHERE region = ${region} AND season = ${seasonId}`;
  const byKey = new Map(stored.map((b) => [`${b.connected_realm}:${b.dungeon}:${b.period}`, b]));
  const currentPeriod = periods[0]!;
  const pending: (Board & { lastModified: string | null })[] = [];
  for (const period of periods) {
    for (const connectedRealm of realmIds) {
      for (const { id: dungeon } of dungeons) {
        const have = byKey.get(`${connectedRealm}:${dungeon}:${period}`);
        const due = !have || (!have.final && (period !== currentPeriod || Date.now() - have.synced_at.getTime() >= CURRENT_WEEK_EVERY_MS));
        if (due) pending.push({ connectedRealm, dungeon, period, lastModified: have?.last_modified ?? null });
      }
    }
  }

  const specClass = new Map(
    (await ctx.sql<{ id: number; class_id: number }[]>`SELECT id, class_id FROM specs WHERE game = 'retail'`).map((s) => [s.id, s.class_id]),
  );
  let read = 0;
  let unchanged = 0;
  let runs = 0;
  await pool(
    pending,
    4,
    async (board) => {
      if (Date.now() > deadline) return;
      try {
        const res = await get<MythicLeaderboard>(
          `/data/wow/connected-realm/${board.connectedRealm}/mythic-leaderboard/${board.dungeon}/period/${board.period}`,
          "dynamic",
          board.lastModified,
        );
        read++;
        const now = new Date();
        if (res.status === 304) {
          unchanged++;
          await ctx.sql`
            UPDATE mplus_boards SET synced_at = ${now}, final = final OR (period <> ${currentPeriod})
            WHERE region = ${region} AND season = ${seasonId} AND connected_realm = ${board.connectedRealm}
              AND dungeon = ${board.dungeon} AND period = ${board.period}`;
          return;
        }
        const data = res.data;
        const groups = data?.leading_groups ?? [];
        runs += groups.length;
        const { characters, best } = bestRuns(board.dungeon, groups);
        await storeRuns(ctx, region, seasonId, [...characters.values()], best, specClass);
        const members = recentRunMembers(board.dungeon, groups, now.getTime() - RUNS_KEPT_DAYS * 86_400_000);
        for (const part of chunks(members, 2000)) {
          await ctx.sql`
            INSERT INTO mplus_runs ${ctx.sql(
              part.map((m) => ({
                region,
                season: seasonId,
                character_id: m.characterId,
                completed_at: m.completedAt,
                dungeon: m.dungeon,
                keystone_level: m.keystoneLevel,
                spec_id: m.specId,
              })),
            )}
            ON CONFLICT DO NOTHING`;
        }
        const ended = data?.period_end_timestamp != null ? data.period_end_timestamp < now.getTime() : board.period !== currentPeriod;
        await ctx.sql`
          INSERT INTO mplus_boards (region, season, connected_realm, dungeon, period, runs, last_modified, synced_at, final)
          VALUES (${region}, ${seasonId}, ${board.connectedRealm}, ${board.dungeon}, ${board.period}, ${groups.length},
            ${res.lastModified ?? null}, ${now}, ${ended})
          ON CONFLICT (region, season, connected_realm, dungeon, period) DO UPDATE SET
            runs = EXCLUDED.runs, last_modified = EXCLUDED.last_modified, synced_at = EXCLUDED.synced_at, final = EXCLUDED.final`;
      } catch (err) {
        ctx.log(`mplus ${region} realm ${board.connectedRealm} dungeon ${board.dungeon} week ${board.period}: ${(err as Error).message}`);
      }
    },
    ctx.stopping,
  );

  // The ladder's top from players' own profiles (adds over-time runs the boards don't list).
  const ladderBefore = await rebuildIfChanged(ctx, region, seasonId, read - unchanged);
  const confirmed = await confirmTop(ctx, region, seasonId, deadline + 60_000);
  const ladder = confirmed > 0 ? await rebuildLadder(ctx, region, seasonId) : ladderBefore;
  const left = pending.length - read;
  return [
    `season ${seasonId}`,
    `${read} boards read (${unchanged} unchanged), ${runs} runs`,
    left > 0 ? `${left} still to read` : "up to date",
    confirmed ? `${confirmed} top profiles read` : null,
    ladder ? `${ladder.rated} rated, title line ${ladder.title ?? "–"}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

async function rebuildIfChanged(ctx: Ctx, region: Region, season: number, changed: number) {
  return changed > 0 ? rebuildLadder(ctx, region, season) : null;
}

/**
 * Reads the Mythic+ profile of the ladder's top players (best first, once a day each) and stores
 * every best run in it, timed or not. Their rating then matches Blizzard's to the decimal.
 */
async function confirmTop(ctx: Ctx, region: Region, season: number, deadline: number): Promise<number> {
  const due = await ctx.sql<{ character_id: number; realm_slug: string; name: string; blizzard_id: number }[]>`
    SELECT r.character_id, c.realm_slug, c.name, c.blizzard_id
    FROM mplus_ratings r
    JOIN characters c ON c.game = 'retail' AND c.region = r.region AND c.id = r.character_id
    LEFT JOIN mplus_profiles p ON p.region = r.region AND p.season = r.season AND p.character_id = r.character_id
    WHERE r.region = ${region} AND r.season = ${season} AND r.rank <= ${PROFILE_TOP}
      AND (p.read_at IS NULL OR p.read_at < now() - make_interval(hours => ${PROFILE_EVERY_HOURS}))
    ORDER BY r.rank
    LIMIT ${PROFILE_TOP}`;
  let done = 0;
  await pool(
    due,
    4,
    async (character) => {
      if (Date.now() > deadline) return;
      const path = `/profile/wow/character/${encodeURIComponent(character.realm_slug)}/${encodeURIComponent(character.name.toLowerCase())}/mythic-keystone-profile/season/${season}`;
      try {
        await ctx.profileLimiter.take();
        const res = await ctx.api.get<MythicProfileSeason>(region, path, { kind: "profile", game: "retail" });
        done++;
        // The name may now belong to another character (a faction change makes a new id): its
        // runs are not this one's. Marked 409 and left as the boards have it.
        const otherId = res.data?.character?.id != null && res.data.character.id !== character.blizzard_id;
        const status = otherId ? 409 : res.status;
        const runs = (otherId ? [] : profileBests(res.data?.best_runs ?? [], character.blizzard_id)).map((best) => ({
          region,
          season,
          character_id: character.character_id,
          dungeon: best.dungeon,
          score: best.score,
          keystone_level: best.keystoneLevel,
          duration_ms: best.durationMs,
          completed_at: best.completedAt,
          spec_id: best.specId,
          timed: best.timed,
        }));
        if (runs.length) {
          // The profile's best per dungeon is authoritative: replace, don't just raise.
          await ctx.sql`
            INSERT INTO mplus_best ${ctx.sql(runs)}
            ON CONFLICT (region, season, character_id, dungeon) DO UPDATE SET
              score = EXCLUDED.score, keystone_level = EXCLUDED.keystone_level, duration_ms = EXCLUDED.duration_ms,
              completed_at = EXCLUDED.completed_at, spec_id = COALESCE(EXCLUDED.spec_id, mplus_best.spec_id), timed = EXCLUDED.timed`;
        }
        await ctx.sql`
          INSERT INTO mplus_profiles (region, season, character_id, read_at, status, rating)
          VALUES (${region}, ${season}, ${character.character_id}, now(), ${status}, ${otherId ? null : res.data?.mythic_rating?.rating ?? null})
          ON CONFLICT (region, season, character_id) DO UPDATE SET read_at = now(), status = EXCLUDED.status, rating = EXCLUDED.rating`;
      } catch (err) {
        ctx.log(`mplus profile ${region} ${character.name}-${character.realm_slug}: ${(err as Error).message}`);
      }
    },
    ctx.stopping,
  );
  return done;
}

async function storeRuns(ctx: Ctx, region: Region, season: number, characters: RunCharacter[], best: BestRun[], specClass: Map<number, number>) {
  // Sorted by id so concurrent writers lock character rows in the same order.
  characters.sort((a, b) => a.characterId - b.characterId);
  best.sort((a, b) => a.characterId - b.characterId);
  for (const part of chunks(characters, 1000)) {
    const rows = part.map((c) => ({
      game: "retail",
      region,
      id: c.characterId,
      blizzard_id: c.blizzardId,
      name: c.name,
      realm_id: c.realmId,
      realm_slug: c.realmSlug,
      faction: c.faction,
      class_id: c.specId != null ? specClass.get(c.specId) ?? null : null,
      spec_id: c.specId,
    }));
    await ctx.sql`
      INSERT INTO characters ${ctx.sql(rows)}
      ON CONFLICT (game, region, id) DO UPDATE SET
        name = EXCLUDED.name,
        realm_slug = EXCLUDED.realm_slug,
        faction = COALESCE(EXCLUDED.faction, characters.faction),
        class_id = COALESCE(characters.class_id, EXCLUDED.class_id),
        spec_id = COALESCE(characters.spec_id, EXCLUDED.spec_id),
        updated_at = now()
      WHERE characters.name IS DISTINCT FROM EXCLUDED.name
         OR characters.realm_slug IS DISTINCT FROM EXCLUDED.realm_slug
         OR (characters.class_id IS NULL AND EXCLUDED.class_id IS NOT NULL)
         OR (characters.spec_id IS NULL AND EXCLUDED.spec_id IS NOT NULL)`;
  }
  for (const part of chunks(best, 1000)) {
    const rows = part.map((b) => ({
      region,
      season,
      character_id: b.characterId,
      dungeon: b.dungeon,
      score: b.score,
      keystone_level: b.keystoneLevel,
      duration_ms: b.durationMs,
      completed_at: b.completedAt,
      spec_id: b.specId,
    }));
    await ctx.sql`
      INSERT INTO mplus_best ${ctx.sql(rows)}
      ON CONFLICT (region, season, character_id, dungeon) DO UPDATE SET
        score = EXCLUDED.score, keystone_level = EXCLUDED.keystone_level, duration_ms = EXCLUDED.duration_ms,
        completed_at = EXCLUDED.completed_at, spec_id = EXCLUDED.spec_id, timed = true
      WHERE EXCLUDED.score > mplus_best.score`;
  }
}

/** Ratings and ranks from the best runs, then the cutoff lines' player counts and the title line. */
async function rebuildLadder(ctx: Ctx, region: Region, season: number): Promise<{ rated: number; title: number | null }> {
  return ctx.sql.begin(async (tx) => {
    // A faction change gives a character a new Blizzard id, and its season carries over: the
    // profile lists the runs done under both ids. Fold each older id's bests into the newest
    // one with the same name, realm and class, so the player is one row with the right rating.
    await tx`
      WITH ids AS (
        SELECT DISTINCT character_id FROM mplus_best WHERE region = ${region} AND season = ${season}
      ), chars AS (
        SELECT c.id, first_value(c.id) OVER (PARTITION BY c.realm_slug, lower(c.name), c.class_id ORDER BY c.blizzard_id DESC) AS keep
        FROM ids JOIN characters c ON c.game = 'retail' AND c.region = ${region} AND c.id = ids.character_id
        WHERE c.class_id IS NOT NULL
      ), pairs AS (
        SELECT id, keep FROM chars WHERE id <> keep
      ), moved AS (
        INSERT INTO mplus_best (region, season, character_id, dungeon, score, keystone_level, duration_ms, completed_at, spec_id, timed)
        SELECT DISTINCT ON (p.keep, b.dungeon) b.region, b.season, p.keep, b.dungeon, b.score, b.keystone_level, b.duration_ms, b.completed_at, b.spec_id, b.timed
        FROM mplus_best b JOIN pairs p ON p.id = b.character_id
        WHERE b.region = ${region} AND b.season = ${season}
        ORDER BY p.keep, b.dungeon, b.score DESC
        ON CONFLICT (region, season, character_id, dungeon) DO UPDATE SET
          score = EXCLUDED.score, keystone_level = EXCLUDED.keystone_level, duration_ms = EXCLUDED.duration_ms,
          completed_at = EXCLUDED.completed_at, spec_id = COALESCE(mplus_best.spec_id, EXCLUDED.spec_id), timed = EXCLUDED.timed
        WHERE EXCLUDED.score > mplus_best.score
      )
      DELETE FROM mplus_best b USING pairs p
      WHERE b.region = ${region} AND b.season = ${season} AND b.character_id = p.id`;
    await tx`DELETE FROM mplus_ratings WHERE region = ${region} AND season = ${season}`;
    await tx`
      INSERT INTO mplus_ratings (region, season, character_id, rank, rating, best_level, dungeons, spec_id, faction)
      SELECT b.region, b.season, b.character_id,
        rank() OVER (ORDER BY sum(b.score) DESC), sum(b.score), COALESCE(max(b.keystone_level) FILTER (WHERE b.timed), 0), count(*),
        (array_agg(b.spec_id ORDER BY b.score DESC))[1], max(c.faction)
      FROM mplus_best b
      LEFT JOIN characters c ON c.game = 'retail' AND c.region = b.region AND c.id = b.character_id
      WHERE b.region = ${region} AND b.season = ${season}
      GROUP BY b.region, b.season, b.character_id`;
    const [{ rated } = { rated: 0 }] = await tx<{ rated: number }[]>`
      SELECT count(*) AS rated FROM mplus_ratings WHERE region = ${region} AND season = ${season}`;
    const position = titlePosition(rated);
    const [line] = position
      ? await tx<{ rating: number }[]>`
          SELECT rating FROM mplus_ratings WHERE region = ${region} AND season = ${season}
          ORDER BY rating DESC OFFSET ${position - 1} LIMIT 1`
      : [];
    if (line) {
      await tx`
        INSERT INTO mplus_cutoffs (region, season, key, name, rating, players, achievement_id)
        VALUES (${region}, ${season}, 'title', 'Top 0.1%', ${line.rating}, ${position}, NULL)
        ON CONFLICT (region, season, key) DO UPDATE SET rating = EXCLUDED.rating, players = EXCLUDED.players`;
    }
    await tx`
      UPDATE mplus_cutoffs k SET players = (
        SELECT count(*) FROM mplus_ratings r WHERE r.region = k.region AND r.season = k.season AND r.rating >= k.rating)
      WHERE k.region = ${region} AND k.season = ${season} AND k.key <> 'title'`;
    return { rated, title: line ? Math.round(line.rating) : null };
  });
}

/**
 * The season's rating achievements (Conqueror 1500, Master 2000, Hero 2500, Legend 3000): names
 * and ratings straight from Blizzard's achievement data, read once per season.
 */
async function syncAchievementLines(ctx: Ctx, region: Region, season: number, seasonName: string | null) {
  const [have] = await ctx.sql<{ n: number }[]>`
    SELECT count(*) AS n FROM mplus_cutoffs WHERE region = ${region} AND season = ${season} AND key <> 'title'`;
  if ((have?.n ?? 0) > 0) return;
  const pattern = keystoneAchievementPattern(seasonName);
  if (!pattern) return;
  await ctx.profileLimiter.take();
  const index = await ctx.api.get<AchievementIndex>(region, "/data/wow/achievement/index", { kind: "static", game: "retail" });
  const matches = (index.data?.achievements ?? []).filter((a) => pattern.test(a.name));
  for (const achievement of matches) {
    await ctx.profileLimiter.take();
    const detail = (await ctx.api.get<AchievementDetail>(region, `/data/wow/achievement/${achievement.id}`, { kind: "static", game: "retail" })).data;
    const rating = achievementRating(detail?.description);
    if (rating == null) continue;
    const name = pattern.exec(achievement.name)?.[1] ?? achievement.name;
    await ctx.sql`
      INSERT INTO mplus_cutoffs (region, season, key, name, rating, players, achievement_id)
      VALUES (${region}, ${season}, ${name.toLowerCase()}, ${`Keystone ${name}`}, ${rating}, 0, ${achievement.id})
      ON CONFLICT (region, season, key) DO UPDATE SET name = EXCLUDED.name, rating = EXCLUDED.rating, achievement_id = EXCLUDED.achievement_id`;
  }
}
