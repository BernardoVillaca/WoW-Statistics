import "server-only";
import { cache } from "react";
import type { TreeLayout } from "@/lib/armory";
import { SPEC_BUCKET, type SpecRank } from "@/lib/ridgeline";
import { BRACKETS, MATCH_PLAYERS, type Bracket, type Faction, type Game, type Region } from "@/lib/wow";
import { db } from "./db";

/** Season, region and game version a page is showing. */
export type Scope = { game: Game; region: Region; season: number; currentSeason: number };

export type SeasonRow = { id: number; name: string | null; isCurrent: boolean; startsAt: Date | null };
export type ClassRow = { id: number; name: string; slug: string; iconUrl: string | null };
export type SpecRow = { id: number; classId: number; name: string; key: string; role: string | null; iconUrl: string | null };
export type BoardRow = { board: string; bracket: Bracket; specId: number | null; entryCount: number; syncedAt: Date | null };

/** A player as every table shows them: class colour, spec icon, realm. */
export type PlayerRef = {
  characterId: number;
  race: string | null;
  gender: string | null;
  name: string;
  realmSlug: string;
  realmName: string | null;
  classId: number | null;
  className: string | null;
  specId: number | null;
  specName: string | null;
  specIcon: string | null;
};

export type StandingRow = PlayerRef & {
  board: string;
  rank: number;
  rating: number;
  played: number;
  won: number;
  lost: number;
  faction: Faction | null;
  /** The Blizzard update their last game on this board showed up in (null: none since we started keeping games). */
  lastPlayed?: Date | null;
};

/** PlayerRef columns; expects aliases c (characters), r (realms), cl (classes), sp (specs). */
const playerColumns = () => db()`
  c.id AS "characterId", c.name, c.realm_slug AS "realmSlug", r.name AS "realmName", c.race, c.gender,
  c.class_id AS "classId", cl.name AS "className",
  sp.id AS "specId", sp.name AS "specName", sp.icon_url AS "specIcon"`;

/** Seasons that have data: the current one, and finished ones once their final copy is in. */
export const getSeasons = cache(async (game: Game): Promise<SeasonRow[]> => {
  return db()<SeasonRow[]>`
    SELECT id, name, is_current AS "isCurrent", starts_at AS "startsAt"
    FROM seasons s
    WHERE game = ${game}
      AND (is_current OR (final_synced_at IS NOT NULL
        AND EXISTS (SELECT 1 FROM boards b WHERE b.game = s.game AND b.season = s.id AND b.entry_count > 0)))
    ORDER BY id DESC`;
});

export const getClasses = cache(async (game: Game): Promise<ClassRow[]> => {
  return db()<ClassRow[]>`
    SELECT id, name, slug, icon_url AS "iconUrl" FROM classes WHERE game = ${game} ORDER BY name`;
});

export const getSpecs = cache(async (game: Game): Promise<SpecRow[]> => {
  return db()<SpecRow[]>`
    SELECT s.id, s.class_id AS "classId", s.name, s.key, s.role, s.icon_url AS "iconUrl"
    FROM specs s JOIN classes c ON c.game = s.game AND c.id = s.class_id
    WHERE s.game = ${game} ORDER BY c.name, s.name`;
});

/** syncedAt: when Blizzard published the copy we have (when we read it, for older rows). */
export const getBoards = cache(async (game: Game, region: Region, season: number): Promise<BoardRow[]> => {
  return db()<BoardRow[]>`
    SELECT board, bracket, spec_id AS "specId", entry_count AS "entryCount", COALESCE(published_at, synced_at) AS "syncedAt"
    FROM boards WHERE game = ${game} AND region = ${region} AND season = ${season}
    ORDER BY board`;
});

/** When Blizzard last published any board of the scope (when we read it, for older rows). */
export const lastSynced = cache(async (game: Game, region: Region, season: number): Promise<Date | null> => {
  const [row] = await db()<{ at: Date | null }[]>`
    SELECT max(COALESCE(published_at, synced_at)) AS at FROM boards WHERE game = ${game} AND region = ${region} AND season = ${season}`;
  return row?.at ?? null;
});

export type StandingsFilter = {
  /** Players of any of these classes... */
  classIds?: number[];
  /** ...or showing any of these specs (a team board: the spec the player was last seen as). */
  specIds?: number[];
  faction?: Faction | null;
  /** Start of a player or realm name. */
  query?: string | null;
};

function likePrefix(text: string): string {
  return `${text.toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/**
 * One page of one or more boards, best first, with the total for paging. Several boards (spec
 * ladders picked together) are merged by rating, and `rank` becomes the position in that merged
 * list; a single board keeps Blizzard's rank.
 */
export async function getStandings(
  scope: Scope,
  boards: string[],
  filter: StandingsFilter,
  page: number,
  pageSize: number,
): Promise<{ rows: StandingRow[]; total: number }> {
  const sql = db();
  const classIds = filter.classIds ?? [];
  const specIds = filter.specIds ?? [];
  const where = sql`
    e.game = ${scope.game} AND e.region = ${scope.region} AND e.season = ${scope.season} AND e.board = ANY(${boards})
    ${
      classIds.length || specIds.length
        ? sql`AND (c.class_id = ANY(${classIds}) OR COALESCE(b.spec_id, c.spec_id) = ANY(${specIds}))`
        : sql``
    }
    ${filter.faction ? sql`AND e.faction = ${filter.faction}` : sql``}
    ${filter.query ? sql`AND (lower(c.name) LIKE ${likePrefix(filter.query)} OR lower(r.name) LIKE ${likePrefix(filter.query)})` : sql``}`;
  const from = sql`
    FROM entries e
    JOIN boards b ON b.game = e.game AND b.region = e.region AND b.season = e.season AND b.board = e.board
    JOIN characters c ON c.game = e.game AND c.region = e.region AND c.id = e.character_id
    LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
    LEFT JOIN specs sp ON sp.game = e.game AND sp.id = COALESCE(b.spec_id, c.spec_id)
    LEFT JOIN classes cl ON cl.game = e.game AND cl.id = c.class_id`;
  const merged = boards.length > 1;
  const offset = (page - 1) * pageSize;
  const [rows, [count]] = await Promise.all([
    sql<StandingRow[]>`
      SELECT e.board, e.rank, e.rating, e.played, e.won, e.lost, e.faction, ${playerColumns()},
        (SELECT max(ev.observed_at) FROM rating_events ev
          WHERE ev.game = e.game AND ev.region = e.region AND ev.character_id = e.character_id
            AND ev.season = e.season AND ev.board = e.board AND ev.played_delta > 0) AS "lastPlayed"
      ${from} WHERE ${where}
      ORDER BY ${merged ? sql`e.rating DESC, e.rank` : sql`e.rank, e.rating DESC`}, c.name
      LIMIT ${pageSize} OFFSET ${offset}`,
    sql<{ total: number }[]>`SELECT count(*) AS total ${from} WHERE ${where}`,
  ]);
  return { rows: merged ? rows.map((row, i) => ({ ...row, rank: offset + i + 1 })) : rows, total: count?.total ?? 0 };
}

/** How many players each board has, for spec pickers. */
export async function boardSizes(scope: Scope, bracket: Bracket): Promise<Map<number, number>> {
  const rows = await db()<{ specId: number; count: number }[]>`
    SELECT spec_id AS "specId", entry_count AS count FROM boards
    WHERE game = ${scope.game} AND region = ${scope.region} AND season = ${scope.season}
      AND bracket = ${bracket} AND spec_id IS NOT NULL`;
  return new Map(rows.map((row) => [row.specId, row.count]));
}

/**
 * Which spec each player's ratings on a Shuffle/Blitz bracket belong to (the overall board
 * doesn't say), for the characters on a page.
 */
export async function soloSpecRatings(scope: Scope, bracket: Bracket, characterIds: number[]) {
  if (!characterIds.length) return [];
  return db()<{ characterId: number; specId: number; rating: number }[]>`
    SELECT e.character_id AS "characterId", b.spec_id AS "specId", e.rating
    FROM entries e
    JOIN boards b ON b.game = e.game AND b.region = e.region AND b.season = e.season AND b.board = e.board
    WHERE e.game = ${scope.game} AND e.region = ${scope.region} AND e.season = ${scope.season}
      AND b.bracket = ${bracket} AND b.spec_id IS NOT NULL AND e.character_id = ANY(${characterIds})`;
}

// ── Alts ────────────────────────────────────────────────────────────────────────────────────

export type AltRating = { bracket: Bracket; specId: number | null; rating: number; faction: Faction | null };
export type AltRow = PlayerRef & { faction: Faction | null; level: number | null; ratings: AltRating[] };

/**
 * Other characters on the same Battle.net account (same pet collection; Retail only), with their
 * best rating per bracket this season, best first. Null when the account isn't known yet.
 */
export async function getAlts(game: Game, region: Region, characterId: number, season: number): Promise<AltRow[] | null> {
  const sql = db();
  const [me] = await sql<{ accountKey: number | null }[]>`
    SELECT account_key AS "accountKey" FROM characters WHERE game = ${game} AND region = ${region} AND id = ${characterId}`;
  if (me?.accountKey == null) return null;
  const alts = await sql<(PlayerRef & { faction: Faction | null; level: number | null })[]>`
    SELECT ${playerColumns()}, c.faction, c.level
    FROM characters c
    LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
    LEFT JOIN specs sp ON sp.game = c.game AND sp.id = c.spec_id
    LEFT JOIN classes cl ON cl.game = c.game AND cl.id = c.class_id
    WHERE c.game = ${game} AND c.region = ${region} AND c.account_key = ${me.accountKey} AND c.id <> ${characterId}`;
  if (!alts.length) return [];
  const ratings = await sql<(AltRating & { characterId: number })[]>`
    SELECT e.character_id AS "characterId", b.bracket, b.spec_id AS "specId", e.rating, e.faction
    FROM entries e
    JOIN boards b ON b.game = e.game AND b.region = e.region AND b.season = e.season AND b.board = e.board
    WHERE e.game = ${game} AND e.region = ${region} AND e.season = ${season}
      AND e.character_id = ANY(${alts.map((alt) => alt.characterId)})
      AND NOT (b.bracket IN ('shuffle', 'blitz') AND b.spec_id IS NULL)`;
  const best = new Map<number, Map<Bracket, AltRating>>();
  for (const { characterId: id, ...rating } of ratings) {
    const byBracket = best.get(id) ?? new Map<Bracket, AltRating>();
    const current = byBracket.get(rating.bracket);
    if (!current || rating.rating > current.rating) byBracket.set(rating.bracket, rating);
    best.set(id, byBracket);
  }
  const top = (alt: AltRow) => Math.max(0, ...alt.ratings.map((r) => r.rating));
  return alts
    .map((alt) => ({ ...alt, ratings: [...(best.get(alt.characterId)?.values() ?? [])] }))
    .sort((a, b) => top(b) - top(a) || a.name.localeCompare(b.name));
}

// ── Cutoffs ─────────────────────────────────────────────────────────────────────────────────

export type CutoffRow = {
  bracket: string;
  title: string;
  faction: Faction | null;
  rating: number;
  specId: number | null;
  specName: string | null;
  specIcon: string | null;
  classId: number | null;
  className: string | null;
};

export async function getCutoffs(scope: Scope): Promise<CutoffRow[]> {
  return db()<CutoffRow[]>`
    SELECT k.bracket, k.title, k.faction, k.rating, k.spec_id AS "specId", sp.name AS "specName",
      sp.icon_url AS "specIcon", sp.class_id AS "classId", cl.name AS "className"
    FROM cutoffs k
    LEFT JOIN specs sp ON sp.game = k.game AND sp.id = k.spec_id
    LEFT JOIN classes cl ON cl.game = k.game AND cl.id = sp.class_id
    WHERE k.game = ${scope.game} AND k.region = ${scope.region} AND k.season = ${scope.season}
    ORDER BY k.bracket, k.rating DESC, k.title`;
}

// ── Statistics ──────────────────────────────────────────────────────────────────────────────

export type SpecCount = { specId: number | null; classId: number | null; count: number };
export type FactionCount = { faction: Faction | null; count: number };
export type Bucket = { from: number; count: number };

/** Boards that make up a bracket for counting: the per-spec boards for Shuffle and Blitz. */
function bracketBoards(bracket: Bracket) {
  const sql = db();
  return bracket === "shuffle" || bracket === "blitz"
    ? sql`b.bracket = ${bracket} AND b.spec_id IS NOT NULL`
    : sql`b.board = ${bracket}`;
}

/** What the statistics page counts: one bracket, a rating floor, optionally some specs only. */
export type Slice = { bracket: Bracket; minRating: number; specIds: number[] | null };

/** A player's spec: the board's on Shuffle/Blitz, their last logged-out spec on team brackets. */
function sliceFrom(scope: Scope, { bracket, minRating, specIds }: Slice) {
  const sql = db();
  return sql`
    FROM entries e
    JOIN boards b ON b.game = e.game AND b.region = e.region AND b.season = e.season AND b.board = e.board
    JOIN characters c ON c.game = e.game AND c.region = e.region AND c.id = e.character_id
    WHERE e.game = ${scope.game} AND e.region = ${scope.region} AND e.season = ${scope.season}
      AND ${bracketBoards(bracket)} AND e.rating >= ${minRating}
      ${specIds ? sql`AND COALESCE(b.spec_id, c.spec_id) = ANY(${specIds})` : sql``}`;
}

export async function getRepresentation(scope: Scope, slice: Slice) {
  const sql = db();
  const from = sliceFrom(scope, slice);
  const [specs, factions, buckets] = await Promise.all([
    sql<SpecCount[]>`
      SELECT COALESCE(b.spec_id, c.spec_id) AS "specId", c.class_id AS "classId", count(*) AS count
      ${from} GROUP BY 1, 2`,
    sql<FactionCount[]>`SELECT e.faction, count(*) AS count ${from} GROUP BY 1`,
    sql<Bucket[]>`SELECT (e.rating / 100) * 100 AS "from", count(*) AS count ${from} GROUP BY 1 ORDER BY 1`,
  ]);
  return { specs, factions, buckets };
}

export type SpecRating = {
  specId: number;
  count: number;
  /** Rating of the spec's Nth best player, null when the spec has fewer players. */
  at: Record<SpecRank, number | null>;
  /** Players per 50 rating, ascending. */
  buckets: Bucket[];
};

export async function getSpecRatings(scope: Scope, slice: Slice): Promise<SpecRating[]> {
  const sql = db();
  const from = sliceFrom(scope, slice);
  const [ranks, buckets] = await Promise.all([
    sql<{ specId: number; count: number; r1: number | null; r10: number | null; r100: number | null; r1000: number | null }[]>`
      WITH ranked AS (
        SELECT COALESCE(b.spec_id, c.spec_id) AS spec, e.rating,
          row_number() OVER (PARTITION BY COALESCE(b.spec_id, c.spec_id) ORDER BY e.rating DESC) AS n
        ${from}
      )
      SELECT spec AS "specId", count(*) AS count,
        max(rating) FILTER (WHERE n = 1) AS r1, max(rating) FILTER (WHERE n = 10) AS r10,
        max(rating) FILTER (WHERE n = 100) AS r100, max(rating) FILTER (WHERE n = 1000) AS r1000
      FROM ranked WHERE spec IS NOT NULL GROUP BY spec`,
    sql<{ specId: number; from: number; count: number }[]>`
      SELECT COALESCE(b.spec_id, c.spec_id) AS "specId", (e.rating / ${SPEC_BUCKET}) * ${SPEC_BUCKET} AS "from", count(*) AS count
      ${from} AND COALESCE(b.spec_id, c.spec_id) IS NOT NULL
      GROUP BY 1, 2 ORDER BY 1, 2`,
  ]);
  const bySpec = new Map<number, Bucket[]>();
  for (const row of buckets) {
    const list = bySpec.get(row.specId) ?? [];
    list.push({ from: row.from, count: row.count });
    bySpec.set(row.specId, list);
  }
  return ranks.map((row) => ({
    specId: row.specId,
    count: row.count,
    at: { 1: row.r1, 10: row.r10, 100: row.r100, 1000: row.r1000 },
    buckets: bySpec.get(row.specId) ?? [],
  }));
}

// ── Activity ────────────────────────────────────────────────────────────────────────────────

/** The windows the Activity page offers, in hours. */
export const ACTIVITY_WINDOWS = [3, 6, 12, 24, 48, 72] as const;

/** Players in one Mythic+ run. */
const RUN_PLAYERS = 5;

/**
 * Games played, not player-games: every ladder player's games divided by the players in one game
 * of that bracket (3v3 by 6, Blitz by 16...). Expects aliases ev (rating_events) and b (boards).
 */
const gameShare = () => db()`
  ev.played_delta::float8 / (${BRACKETS.map((b) => MATCH_PLAYERS[b])}::int[])[array_position(${[...BRACKETS]}::text[], b.bracket::text)]`;
const matchGames = () => db()`round(sum(${gameShare()}))::int`;

/**
 * One person: their Battle.net account once a character's pets have been read (alts share it),
 * else the character itself. Expects alias c (characters).
 */
const personKey = () => db()`COALESCE('a' || c.account_key, 'c' || c.id)`;

/** A rating filter: each bracket by its own rating (PvP rating, or Mythic+ rating). Null ends are open. */
export type RatingRange = { min: number | null; max: number | null };
export const ANY_RATING: RatingRange = { min: null, max: null };
/** Expects alias ev (rating_events): the rating after each update the player played in. */
const pvpRating = (range: RatingRange) => {
  const sql = db();
  return sql`${range.min != null ? sql`AND ev.rating >= ${range.min}` : sql``} ${range.max != null ? sql`AND ev.rating <= ${range.max}` : sql``}`;
};
/** Expects alias rt (mplus_ratings): the character's Mythic+ rating. */
const mythicRating = (range: RatingRange) => {
  const sql = db();
  return sql`${range.min != null ? sql`AND rt.rating >= ${range.min}` : sql``} ${range.max != null ? sql`AND rt.rating <= ${range.max}` : sql``}`;
};

/** Lowest and highest rating among everyone who played in the last 3 days, all brackets (the slider's ends). */
export async function getActivityRatingBounds(scope: Scope): Promise<[number, number] | null> {
  const mythic = scope.game === "retail";
  const longest = Math.max(...ACTIVITY_WINDOWS);
  const [row] = await db()<{ lo: number | null; hi: number | null }[]>`
    WITH pvp AS (
      SELECT min(rating) AS lo, max(rating) AS hi FROM rating_events
      WHERE game = ${scope.game} AND region = ${scope.region} AND season = ${scope.season}
        AND observed_at > now() - make_interval(hours => ${longest}) AND played_delta > 0
    ), mp AS (
      SELECT min(rt.rating) AS lo, max(rt.rating) AS hi
      FROM (SELECT DISTINCT season, character_id FROM mplus_runs
            WHERE ${mythic} AND region = ${scope.region} AND completed_at > now() - make_interval(hours => ${longest})) r
      JOIN mplus_ratings rt ON rt.region = ${scope.region} AND rt.season = r.season AND rt.character_id = r.character_id
    )
    SELECT LEAST(pvp.lo, mp.lo)::int AS lo, GREATEST(pvp.hi, mp.hi)::int AS hi FROM pvp, mp`;
  if (row?.lo == null || row.hi == null || row.hi <= row.lo) return null;
  return [Math.floor(row.lo / 100) * 100, Math.ceil(row.hi / 100) * 100];
}

/** "all" is everyone once (PvP and Mythic+), "pvp" everyone who played any PvP bracket. */
export type ActivityKey = "all" | "pvp" | Bracket | "mplus";
export type ActivityCount = { key: ActivityKey; players: number; characters: number; matched: number; games: number };
export type ActivityHistory = {
  /** Hours of history behind the PvP numbers and the Mythic+ ones: longer windows aren't complete. */
  pvpHours: number;
  mplusHours: number;
  pvpSince: Date | null;
};

export async function getActivityHistory(scope: Scope): Promise<ActivityHistory> {
  const mythic = scope.game === "retail";
  const [row] = await db()<{ pvp_since: Date | null; pvp_hours: number | null; mplus_hours: number | null }[]>`
    SELECT p.since AS pvp_since, (extract(epoch FROM now() - p.since) / 3600)::float8 AS pvp_hours,
      (extract(epoch FROM now() - m.since) / 3600)::float8 AS mplus_hours
    FROM (SELECT min(observed_at) AS since FROM rating_events WHERE game = ${scope.game} AND region = ${scope.region} AND season = ${scope.season}) p,
      (SELECT min(completed_at) AS since FROM mplus_runs WHERE ${mythic} AND region = ${scope.region}) m`;
  return { pvpHours: row?.pvp_hours ?? 0, mplusHours: row?.mplus_hours ?? 0, pvpSince: row?.pvp_since ?? null };
}

/**
 * People who played in the window, per bracket and in total: a person is an account, not a
 * character, and counts once however many brackets (or alts) they played. Games are games, not
 * player-games; Mythic+ games are runs.
 */
export async function getActivityCounts(scope: Scope, hours: number, range: RatingRange = ANY_RATING): Promise<Map<ActivityKey, ActivityCount>> {
  const sql = db();
  const mythic = scope.game === "retail";
  const rows = await sql<{ key: ActivityKey | null; players: number; characters: number; matched: number; games: number }[]>`
      WITH pvp AS (
        SELECT ${personKey()} AS person, c.id AS character_id, c.account_key IS NOT NULL AS matched, b.bracket::text AS bracket, ${gameShare()} AS games
        FROM rating_events ev
        JOIN boards b ON b.game = ev.game AND b.region = ev.region AND b.season = ev.season AND b.board = ev.board
        JOIN characters c ON c.game = ev.game AND c.region = ev.region AND c.id = ev.character_id
        WHERE ev.game = ${scope.game} AND ev.region = ${scope.region} AND ev.season = ${scope.season}
          AND ev.observed_at > now() - make_interval(hours => ${hours}) AND ev.played_delta > 0 ${pvpRating(range)}
      ), mp AS (
        SELECT ${personKey()} AS person, c.id AS character_id, c.account_key IS NOT NULL AS matched, 'mplus' AS bracket, 1.0::float8 / ${RUN_PLAYERS} AS games
        FROM mplus_runs mr
        JOIN characters c ON c.game = 'retail' AND c.region = mr.region AND c.id = mr.character_id
        LEFT JOIN mplus_ratings rt ON rt.region = mr.region AND rt.season = mr.season AND rt.character_id = mr.character_id
        WHERE ${mythic} AND mr.region = ${scope.region} AND mr.completed_at > now() - make_interval(hours => ${hours}) ${mythicRating(range)}
      ), played AS (
        SELECT * FROM pvp UNION ALL SELECT * FROM mp
      )
      SELECT COALESCE(bracket, 'all') AS key, count(DISTINCT person) AS players, count(DISTINCT character_id) AS characters,
        count(DISTINCT character_id) FILTER (WHERE matched) AS matched, round(sum(games))::int AS games
      FROM played GROUP BY GROUPING SETS ((bracket), ())
      UNION ALL
      SELECT 'pvp', count(DISTINCT person), count(DISTINCT character_id), count(DISTINCT character_id) FILTER (WHERE matched), round(sum(games))::int
      FROM pvp`;
  const counts = new Map<ActivityKey, ActivityCount>();
  for (const row of rows) {
    const key = (row.key ?? "all") as ActivityKey;
    counts.set(key, { key, players: row.players, characters: row.characters, matched: row.matched, games: row.games ?? 0 });
  }
  return counts;
}

/** A person who played a bracket in the window: their highest rated character there, alts' games added up. */
export type BracketPlayer = PlayerRef & {
  bracket: Bracket;
  rating: number;
  /** Rating change of the shown character over the window. */
  change: number;
  games: number;
  won: number;
  lost: number;
  alts: number;
  lastAt: Date;
};

/**
 * Everyone who played a PvP bracket in the window, best rating first. With no bracket: every PvP
 * bracket, one row per person and bracket (someone who played two shows twice).
 */
export async function getBracketPlayers(scope: Scope, hours: number, bracket: Bracket | null, page: number, pageSize: number, range: RatingRange = ANY_RATING) {
  const sql = db();
  const rows = await sql<(BracketPlayer & { total: number })[]>`
    WITH g AS (
      SELECT ${personKey()} AS person, b.bracket::text AS bracket, ev.character_id, ev.board, b.spec_id,
        sum(ev.played_delta) AS games, sum(ev.won_delta) AS won, sum(ev.lost_delta) AS lost, sum(ev.rating_delta) AS change,
        (array_agg(ev.rating ORDER BY ev.observed_at DESC))[1] AS rating, max(ev.observed_at) AS last_at
      FROM rating_events ev
      JOIN boards b ON b.game = ev.game AND b.region = ev.region AND b.season = ev.season AND b.board = ev.board
      JOIN characters c ON c.game = ev.game AND c.region = ev.region AND c.id = ev.character_id
      WHERE ev.game = ${scope.game} AND ev.region = ${scope.region} AND ev.season = ${scope.season}
        AND ev.observed_at > now() - make_interval(hours => ${hours}) AND ev.played_delta > 0 ${pvpRating(range)}
        ${bracket ? sql`AND b.bracket = ${bracket}` : sql``}
      GROUP BY 1, 2, 3, 4, 5
    ), p AS (
      SELECT person, bracket, max(rating) AS rating,
        (array_agg(character_id ORDER BY rating DESC, character_id))[1] AS character_id,
        (array_agg(spec_id ORDER BY rating DESC, character_id))[1] AS spec_id,
        (array_agg(change ORDER BY rating DESC, character_id))[1] AS change,
        sum(games)::bigint AS games, sum(won)::bigint AS won, sum(lost)::bigint AS lost,
        count(DISTINCT character_id) - 1 AS alts, max(last_at) AS last_at
      FROM g GROUP BY person, bracket
    )
    SELECT p.bracket, p.rating, p.change, p.games, p.won, p.lost, p.alts, p.last_at AS "lastAt", count(*) OVER () AS total, ${playerColumns()}
    FROM p
    JOIN characters c ON c.game = ${scope.game} AND c.region = ${scope.region} AND c.id = p.character_id
    LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
    LEFT JOIN specs sp ON sp.game = c.game AND sp.id = COALESCE(p.spec_id, c.spec_id)
    LEFT JOIN classes cl ON cl.game = c.game AND cl.id = c.class_id
    ORDER BY p.rating DESC, c.id
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  return { rows, total: rows[0]?.total ?? 0 };
}

/** A person who ran keys in the window: their highest rated character, alts' runs added up. */
export type MythicPlayer = PlayerRef & { rating: number | null; runs: number; best: number; alts: number; lastAt: Date };

/** Everyone who finished a Mythic+ run in the window (as the weekly boards list them), best rating first. */
export async function getMythicPlayers(
  region: Region,
  hours: number,
  page: number,
  pageSize: number,
  range: RatingRange = ANY_RATING,
  order: "rating" | "runs" = "rating",
) {
  const sql = db();
  const rows = await sql<(MythicPlayer & { total: number })[]>`
    WITH g AS (
      SELECT ${personKey()} AS person, mr.character_id, rt.rating, count(*) AS runs, max(mr.keystone_level) AS best,
        max(mr.completed_at) AS last_at, (array_agg(mr.spec_id ORDER BY mr.completed_at DESC))[1] AS spec_id
      FROM mplus_runs mr
      JOIN characters c ON c.game = 'retail' AND c.region = mr.region AND c.id = mr.character_id
      LEFT JOIN mplus_ratings rt ON rt.region = mr.region AND rt.season = mr.season AND rt.character_id = mr.character_id
      WHERE mr.region = ${region} AND mr.completed_at > now() - make_interval(hours => ${hours}) ${mythicRating(range)}
      GROUP BY 1, 2, 3
    ), p AS (
      SELECT person, max(rating) AS rating,
        (array_agg(character_id ORDER BY rating DESC NULLS LAST, runs DESC, character_id))[1] AS character_id,
        (array_agg(spec_id ORDER BY rating DESC NULLS LAST, runs DESC, character_id))[1] AS spec_id,
        sum(runs)::bigint AS runs, max(best) AS best, count(*) - 1 AS alts, max(last_at) AS last_at
      FROM g GROUP BY person
    )
    SELECT p.rating, p.runs, p.best, p.alts, p.last_at AS "lastAt", count(*) OVER () AS total, ${playerColumns()}
    FROM p
    JOIN characters c ON c.game = 'retail' AND c.region = ${region} AND c.id = p.character_id
    LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
    LEFT JOIN specs sp ON sp.game = c.game AND sp.id = COALESCE(p.spec_id, c.spec_id)
    LEFT JOIN classes cl ON cl.game = c.game AND cl.id = c.class_id
    ORDER BY ${order === "runs" ? sql`p.runs DESC, p.rating DESC NULLS LAST` : sql`p.rating DESC NULLS LAST, p.runs DESC`}, c.id
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  return { rows, total: rows[0]?.total ?? 0 };
}

/** A person's highest timed key in the window (the weekly boards list timed runs only). */
export type HighKey = PlayerRef & { rating: number | null; level: number; dungeon: string | null; completedAt: Date };

/** Who timed the highest keys in the window, one row per person. */
export async function getHighestKeys(region: Region, hours: number, range: RatingRange = ANY_RATING, page = 1, pageSize = 10) {
  const rows = await db()<(HighKey & { total: number })[]>`
    WITH g AS (
      SELECT ${personKey()} AS person, mr.character_id, mr.keystone_level, mr.dungeon, mr.completed_at, mr.spec_id, rt.rating
      FROM mplus_runs mr
      JOIN characters c ON c.game = 'retail' AND c.region = mr.region AND c.id = mr.character_id
      LEFT JOIN mplus_ratings rt ON rt.region = mr.region AND rt.season = mr.season AND rt.character_id = mr.character_id
      WHERE mr.region = ${region} AND mr.completed_at > now() - make_interval(hours => ${hours}) ${mythicRating(range)}
    ), best AS (
      SELECT DISTINCT ON (person) * FROM g ORDER BY person, keystone_level DESC, completed_at
    )
    SELECT best.rating, best.keystone_level AS level, d.name AS dungeon, best.completed_at AS "completedAt", count(*) OVER () AS total, ${playerColumns()}
    FROM best
    JOIN characters c ON c.game = 'retail' AND c.region = ${region} AND c.id = best.character_id
    LEFT JOIN mplus_dungeons d ON d.id = best.dungeon
    LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
    LEFT JOIN specs sp ON sp.game = c.game AND sp.id = COALESCE(best.spec_id, c.spec_id)
    LEFT JOIN classes cl ON cl.game = c.game AND cl.id = c.class_id
    ORDER BY best.keystone_level DESC, best.rating DESC NULLS LAST, c.id
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  return { rows, total: rows[0]?.total ?? 0 };
}

export type ActivityPlayer = PlayerRef & {
  board: string;
  bracket: Bracket;
  games: number;
  won: number;
  lost: number;
  ratingChange: number;
  rating: number;
};

/** A person (account) in the window: their most played character, with every alt's games added up. */
/** A person in one bracket: alts' games added up under their most played character there. */
export type ActivePerson = PlayerRef & {
  bracket: Bracket;
  games: number;
  won: number;
  lost: number;
  /** Characters of the same account that played this bracket too. */
  alts: number;
  /** Rating of the shown character in this bracket. */
  rating: number;
};

/** Climbers only count players at least this high, so placement games don't fill the list. */
export const CLIMBER_MIN_RATING = 1800;

/** The PvP side of the window: who played most, who climbed most, when, and at what rating. */
export async function getActivity(
  scope: Scope,
  hours: number,
  range: RatingRange = ANY_RATING,
  bracket: Bracket | null = null,
  pages: { active: number; climbers: number; size: number } = { active: 1, climbers: 1, size: 10 },
) {
  const sql = db();
  const events = sql`
    rating_events ev
    JOIN boards b ON b.game = ev.game AND b.region = ev.region AND b.season = ev.season AND b.board = ev.board`;
  const where = (windowHours: number) => sql`
    ev.game = ${scope.game} AND ev.region = ${scope.region} AND ev.season = ${scope.season}
    AND ev.observed_at > now() - make_interval(hours => ${windowHours}) AND ev.played_delta > 0 ${pvpRating(range)}
    ${bracket ? sql`AND b.bracket = ${bracket}` : sql``}`;
  const grouped = sql`
    SELECT ev.game, ev.region, ev.character_id, ev.board, b.bracket, b.spec_id,
      sum(ev.played_delta) AS games, sum(ev.won_delta) AS won, sum(ev.lost_delta) AS lost,
      sum(ev.rating_delta) AS rating_change, (array_agg(ev.rating ORDER BY ev.observed_at DESC))[1] AS rating
    FROM ${events} WHERE ${where(hours)}
    GROUP BY ev.game, ev.region, ev.character_id, ev.board, b.bracket, b.spec_id`;

  const [mostActive, climbers, byRating] = await Promise.all([
    // One row per person and bracket (someone who played two brackets a lot shows twice).
    // Alts of one account in the same bracket are one person: their games add up, shown under
    // the character they played most there, with that character's rating.
    sql<(ActivePerson & { total: number })[]>`
      WITH g AS (
        SELECT ${personKey()} AS person, ev.character_id, ev.board, b.bracket::text AS bracket, b.spec_id,
          sum(ev.played_delta) AS games, sum(ev.won_delta) AS won, sum(ev.lost_delta) AS lost,
          (array_agg(ev.rating ORDER BY ev.observed_at DESC))[1] AS rating
        FROM ${events}
        JOIN characters c ON c.game = ev.game AND c.region = ev.region AND c.id = ev.character_id
        WHERE ${where(hours)}
        GROUP BY 1, 2, 3, 4, 5
      ), pb AS (
        SELECT person, bracket, sum(games)::bigint AS games, sum(won)::bigint AS won, sum(lost)::bigint AS lost,
          count(DISTINCT character_id) - 1 AS alts,
          (array_agg(character_id ORDER BY games DESC, rating DESC))[1] AS character_id,
          (array_agg(spec_id ORDER BY games DESC, rating DESC))[1] AS spec_id,
          (array_agg(rating ORDER BY games DESC, rating DESC))[1] AS rating,
          count(*) OVER () AS total
        FROM g GROUP BY person, bracket
        ORDER BY 3 DESC, person, bracket
        LIMIT ${pages.size} OFFSET ${(pages.active - 1) * pages.size}
      )
      SELECT pb.bracket, pb.games, pb.won, pb.lost, pb.alts, pb.rating, pb.total, ${playerColumns()}
      FROM pb
      JOIN characters c ON c.game = ${scope.game} AND c.region = ${scope.region} AND c.id = pb.character_id
      LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
      LEFT JOIN specs sp ON sp.game = c.game AND sp.id = COALESCE(pb.spec_id, c.spec_id)
      LEFT JOIN classes cl ON cl.game = c.game AND cl.id = c.class_id
      ORDER BY pb.games DESC, c.id`,
    sql<(ActivityPlayer & { total: number })[]>`
      SELECT g.board, g.bracket, g.games, g.won, g.lost, g.rating_change AS "ratingChange", g.rating, count(*) OVER () AS total, ${playerColumns()}
      FROM (${grouped}) g
      JOIN characters c ON c.game = g.game AND c.region = g.region AND c.id = g.character_id
      LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
      LEFT JOIN specs sp ON sp.game = c.game AND sp.id = COALESCE(g.spec_id, c.spec_id)
      LEFT JOIN classes cl ON cl.game = c.game AND cl.id = c.class_id
      -- New players' placement games (288 -> 864) would otherwise fill the list.
      WHERE g.rating_change > 0 AND g.rating >= ${CLIMBER_MIN_RATING}
      ORDER BY g.rating_change DESC, g.rating DESC, c.id
      LIMIT ${pages.size} OFFSET ${(pages.climbers - 1) * pages.size}`,
    sql<{ band: number; games: number }[]>`
      SELECT width_bucket(ev.rating, ARRAY[1600, 1800, 2100, 2400, 2700]) AS band, ${matchGames()} AS games
      FROM ${events} WHERE ${where(hours)} GROUP BY 1 ORDER BY 1`,
  ]);
  return {
    mostActive: { rows: mostActive, total: mostActive[0]?.total ?? 0 },
    climbers: { rows: climbers, total: climbers[0]?.total ?? 0 },
    byRating,
  };
}

/** The window's six slots, oldest first: when each starts and how many played in it. */
export type ActivitySlot = { start: Date; players: number; games: number };

/**
 * The window cut into six equal slots on round clock times (2-hour slots on the hour for 12
 * hours), the last one still running. People count once per slot; games are games (runs for
 * Mythic+). A PvP update carries the games played since the board's previous update, so those
 * games are spread evenly over that span: a 3-hour update feeds every slot it covers, and a slot
 * between two updates isn't left empty. Mythic+ runs have their own finish time.
 */
export async function getActivityTimeline(scope: Scope, hours: number, range: RatingRange, tab: Bracket | "mplus" | null): Promise<ActivitySlot[]> {
  const sql = db();
  const size = Math.round((hours * 3600) / 6);
  const pvp = tab !== "mplus";
  const mythic = scope.game === "retail" && (tab === null || tab === "mplus");
  const rows = await sql<{ start: Date; players: number; games: number }[]>`
    WITH slots AS (
      SELECT k, to_timestamp(k * ${size}) AS s0, to_timestamp((k + 1) * ${size}) AS s1
      FROM generate_series(floor(extract(epoch FROM now()) / ${size})::bigint - 5, floor(extract(epoch FROM now()) / ${size})::bigint) AS k
    ), window_start AS (
      SELECT min(s0) AS t0 FROM slots
    ), updates AS (
      -- Each board's updates and the one before (the first one we have covers the usual 3 hours).
      SELECT board, at, COALESCE(lag(at) OVER (PARTITION BY board ORDER BY at), at - interval '3 hours') AS prev
      FROM (
        SELECT DISTINCT board, observed_at AS at FROM rating_events
        WHERE ${pvp} AND game = ${scope.game} AND region = ${scope.region} AND season = ${scope.season}
          AND observed_at > (SELECT t0 FROM window_start) - interval '12 hours'
      ) x
    ), played AS (
      SELECT ${personKey()} AS person, u.prev AS a0, ev.observed_at AS a1, ${gameShare()} AS games
      FROM rating_events ev
      JOIN boards b ON b.game = ev.game AND b.region = ev.region AND b.season = ev.season AND b.board = ev.board
      JOIN characters c ON c.game = ev.game AND c.region = ev.region AND c.id = ev.character_id
      JOIN updates u ON u.board = ev.board AND u.at = ev.observed_at
      WHERE ${pvp} AND ev.game = ${scope.game} AND ev.region = ${scope.region} AND ev.season = ${scope.season}
        AND ev.observed_at > (SELECT t0 FROM window_start) AND ev.played_delta > 0 ${pvpRating(range)}
        ${tab && tab !== "mplus" ? sql`AND b.bracket = ${tab}` : sql``}
      UNION ALL
      SELECT ${personKey()}, mr.completed_at, mr.completed_at, 1.0::float8 / ${RUN_PLAYERS}
      FROM mplus_runs mr
      JOIN characters c ON c.game = 'retail' AND c.region = mr.region AND c.id = mr.character_id
      LEFT JOIN mplus_ratings rt ON rt.region = mr.region AND rt.season = mr.season AND rt.character_id = mr.character_id
      WHERE ${mythic} AND mr.region = ${scope.region} AND mr.completed_at >= (SELECT t0 FROM window_start) ${mythicRating(range)}
    )
    SELECT s.s0 AS start, count(DISTINCT p.person) AS players,
      COALESCE(round(sum(p.games * CASE WHEN p.a1 = p.a0 THEN 1
        ELSE extract(epoch FROM LEAST(p.a1, s.s1) - GREATEST(p.a0, s.s0)) / extract(epoch FROM p.a1 - p.a0) END)), 0)::int AS games
    FROM slots s
    LEFT JOIN played p ON CASE WHEN p.a1 = p.a0 THEN p.a0 >= s.s0 AND p.a0 < s.s1 ELSE p.a0 < s.s1 AND p.a1 > s.s0 END
    GROUP BY s.k, s.s0 ORDER BY s.k`;
  return rows;
}

/** Games and active players in the last `hours`, per bracket (overview page). */
export async function getActivitySummary(scope: Scope, hours: number) {
  const rows = await db()<{ bracket: Bracket; games: number; players: number }[]>`
    SELECT b.bracket, ${matchGames()} AS games, count(DISTINCT ev.character_id) AS players
    FROM rating_events ev
    JOIN boards b ON b.game = ev.game AND b.region = ev.region AND b.season = ev.season AND b.board = ev.board
    WHERE ev.game = ${scope.game} AND ev.region = ${scope.region} AND ev.season = ${scope.season}
      AND ev.observed_at > now() - make_interval(hours => ${hours})
    GROUP BY 1 ORDER BY 2 DESC`;
  return rows;
}

// ── Overview ────────────────────────────────────────────────────────────────────────────────

export async function getTracked(scope: Scope) {
  const [row] = await db()<{ players: number; boards: number }[]>`
    SELECT count(DISTINCT character_id) AS players, count(DISTINCT board) AS boards
    FROM entries WHERE game = ${scope.game} AND region = ${scope.region} AND season = ${scope.season}`;
  return row ?? { players: 0, boards: 0 };
}

// ── Characters ──────────────────────────────────────────────────────────────────────────────

export type CharacterRow = PlayerRef & {
  blizzardId: number;
  game: Game;
  region: Region;
  faction: Faction | null;
  race: string | null;
  level: number | null;
  guild: string | null;
  lastLoginAt: Date | null;
  profileAt: Date | null;
};

export async function findCharacter(game: Game, region: Region, realmSlug: string, name: string): Promise<CharacterRow | null> {
  const [row] = await db()<CharacterRow[]>`
    SELECT c.game, c.region, c.blizzard_id AS "blizzardId", c.faction, c.race, c.gender, c.level, c.guild,
      c.last_login_at AS "lastLoginAt", c.profile_at AS "profileAt",
      c.id AS "characterId", c.name, c.realm_slug AS "realmSlug", r.name AS "realmName",
      c.class_id AS "classId", cl.name AS "className", sp.id AS "specId", sp.name AS "specName", sp.icon_url AS "specIcon"
    FROM characters c
    LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
    LEFT JOIN specs sp ON sp.game = c.game AND sp.id = c.spec_id
    LEFT JOIN classes cl ON cl.game = c.game AND cl.id = c.class_id
    WHERE c.game = ${game} AND c.region = ${region} AND c.realm_slug = ${realmSlug} AND lower(c.name) = ${name.toLowerCase()}
    -- A name can belong to an old, deleted character from a past season too: prefer the one
    -- ranked most recently.
    ORDER BY (SELECT max(e.season) FROM entries e WHERE e.game = c.game AND e.region = c.region AND e.character_id = c.id) DESC NULLS LAST,
      c.updated_at DESC
    LIMIT 1`;
  return row ?? null;
}

export type CharacterStanding = {
  season: number;
  seasonName: string | null;
  board: string;
  bracket: Bracket;
  rank: number;
  rating: number;
  played: number;
  won: number;
  lost: number;
  specId: number | null;
  specName: string | null;
  specIcon: string | null;
};

export async function characterStandings(game: Game, region: Region, characterId: number): Promise<CharacterStanding[]> {
  return db()<CharacterStanding[]>`
    SELECT e.season, s.name AS "seasonName", e.board, b.bracket, e.rank, e.rating, e.played, e.won, e.lost,
      b.spec_id AS "specId", sp.name AS "specName", sp.icon_url AS "specIcon"
    FROM entries e
    JOIN boards b ON b.game = e.game AND b.region = e.region AND b.season = e.season AND b.board = e.board
    LEFT JOIN seasons s ON s.game = e.game AND s.id = e.season
    LEFT JOIN specs sp ON sp.game = e.game AND sp.id = b.spec_id
    WHERE e.game = ${game} AND e.region = ${region} AND e.character_id = ${characterId}
    ORDER BY e.season DESC, e.rating DESC`;
}

export type HistoryPoint = { board: string; observedAt: Date; rating: number };

export async function characterHistory(game: Game, region: Region, characterId: number, season: number): Promise<HistoryPoint[]> {
  return db()<HistoryPoint[]>`
    SELECT board, observed_at AS "observedAt", rating FROM rating_events
    WHERE game = ${game} AND region = ${region} AND character_id = ${characterId} AND season = ${season}
    ORDER BY observed_at`;
}

export type SearchResult = PlayerRef & { game: Game; region: Region; best: number | null; bestBoard: string | null };

export async function searchCharacters(query: string, limit = 50): Promise<SearchResult[]> {
  return db()<SearchResult[]>`
    SELECT c.game, c.region, c.id AS "characterId", c.name, c.realm_slug AS "realmSlug", r.name AS "realmName", c.race, c.gender,
      c.class_id AS "classId", cl.name AS "className", sp.id AS "specId", sp.name AS "specName", sp.icon_url AS "specIcon",
      best.rating AS best, best.board AS "bestBoard"
    FROM characters c
    LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
    LEFT JOIN specs sp ON sp.game = c.game AND sp.id = c.spec_id
    LEFT JOIN classes cl ON cl.game = c.game AND cl.id = c.class_id
    LEFT JOIN LATERAL (
      SELECT e.rating, e.board FROM entries e
      JOIN seasons s ON s.game = e.game AND s.id = e.season AND s.is_current
      WHERE e.game = c.game AND e.region = c.region AND e.character_id = c.id
      ORDER BY e.rating DESC LIMIT 1
    ) best ON true
    WHERE lower(c.name) LIKE ${likePrefix(query)}
    ORDER BY best.rating DESC NULLS LAST, c.name
    LIMIT ${limit}`;
}

/** A retail spec's talent tree layout (icons included), as stored by the collector. */
export async function getTalentTree(game: Game, specId: number): Promise<TreeLayout | null> {
  const [row] = await db()<{ data: TreeLayout }[]>`SELECT data FROM talent_trees WHERE game = ${game} AND spec_id = ${specId}`;
  return row?.data ?? null;
}

// ── Status ──────────────────────────────────────────────────────────────────────────────────

export type JobStatus = { job: string; lastRunAt: Date | null; lastOkAt: Date | null; lastError: string | null; lastSummary: string | null };

export async function collectorStatus(): Promise<JobStatus[]> {
  return db()<JobStatus[]>`
    SELECT job, last_run_at AS "lastRunAt", last_ok_at AS "lastOkAt", last_error AS "lastError", last_summary AS "lastSummary"
    FROM collector_jobs ORDER BY job`;
}

export async function profileCoverage(game: Game, region: Region, season: number) {
  const [row] = await db()<{ players: number; known: number }[]>`
    SELECT count(*) AS players, count(*) FILTER (WHERE c.class_id IS NOT NULL) AS known
    FROM (SELECT DISTINCT character_id FROM entries WHERE game = ${game} AND region = ${region} AND season = ${season}) e
    JOIN characters c ON c.game = ${game} AND c.region = ${region} AND c.id = e.character_id`;
  return row ?? { players: 0, known: 0 };
}

// ── Mythic+ ─────────────────────────────────────────────────────────────────────────────────

export type MythicSeasonRow = { id: number; name: string | null; rated: number; updatedAt: Date | null };

/** The region's current Mythic+ season and how many rated players its ladder has (Retail). */
export const getMythicSeason = cache(async (region: Region): Promise<MythicSeasonRow | null> => {
  const [row] = await db()<MythicSeasonRow[]>`
    SELECT s.id, s.name,
      (SELECT count(*) FROM mplus_ratings r WHERE r.region = s.region AND r.season = s.id) AS rated,
      (SELECT max(synced_at) FROM mplus_boards b WHERE b.region = s.region AND b.season = s.id AND b.runs > 0) AS "updatedAt"
    FROM mplus_seasons s WHERE s.region = ${region} AND s.is_current`;
  return row ?? null;
});

export type MythicRow = PlayerRef & {
  rank: number;
  rating: number;
  bestLevel: number;
  dungeons: number;
  faction: Faction | null;
  /** Their last run on the weekly boards in the past 8 days (null: none). */
  lastPlayed: Date | null;
};

/** One page of the Mythic+ ladder, best first. Class/spec picks match the spec of each player's best run. */
export async function getMythicStandings(
  region: Region,
  season: number,
  filter: StandingsFilter,
  page: number,
  pageSize: number,
): Promise<{ rows: MythicRow[]; total: number }> {
  const sql = db();
  const classIds = filter.classIds ?? [];
  const specIds = filter.specIds ?? [];
  const where = sql`
    m.region = ${region} AND m.season = ${season}
    ${classIds.length || specIds.length ? sql`AND (sp.class_id = ANY(${classIds}) OR m.spec_id = ANY(${specIds}))` : sql``}
    ${filter.faction ? sql`AND m.faction = ${filter.faction}` : sql``}
    ${filter.query ? sql`AND (lower(c.name) LIKE ${likePrefix(filter.query)} OR lower(r.name) LIKE ${likePrefix(filter.query)})` : sql``}`;
  const from = sql`
    FROM mplus_ratings m
    JOIN characters c ON c.game = 'retail' AND c.region = m.region AND c.id = m.character_id
    LEFT JOIN realms r ON r.game = c.game AND r.region = c.region AND r.id = c.realm_id
    LEFT JOIN specs sp ON sp.game = 'retail' AND sp.id = m.spec_id
    LEFT JOIN classes cl ON cl.game = 'retail' AND cl.id = sp.class_id`;
  const offset = (page - 1) * pageSize;
  const [rows, [count]] = await Promise.all([
    sql<MythicRow[]>`
      SELECT m.rank, m.rating, m.best_level AS "bestLevel", m.dungeons, m.faction,
        c.id AS "characterId", c.name, c.realm_slug AS "realmSlug", r.name AS "realmName", c.race, c.gender,
        sp.class_id AS "classId", cl.name AS "className", sp.id AS "specId", sp.name AS "specName", sp.icon_url AS "specIcon",
        (SELECT max(mr.completed_at) FROM mplus_runs mr WHERE mr.region = m.region AND mr.character_id = m.character_id) AS "lastPlayed"
      ${from} WHERE ${where}
      ORDER BY m.rank, c.name
      LIMIT ${pageSize} OFFSET ${offset}`,
    sql<{ total: number }[]>`SELECT count(*) AS total ${from} WHERE ${where}`,
  ]);
  return { rows, total: count?.total ?? 0 };
}

export type MythicCutoff = { key: string; name: string; rating: number; players: number };

export const getMythicCutoffs = cache(async (region: Region, season: number): Promise<MythicCutoff[]> => {
  return db()<MythicCutoff[]>`
    SELECT key, name, rating, players FROM mplus_cutoffs
    WHERE region = ${region} AND season = ${season}
    ORDER BY rating DESC`;
});

export type MythicDungeonBest = { dungeon: number; name: string; keystoneLevel: number; score: number; durationMs: number; completedAt: Date };
export type CharacterMythic = { rank: number; rating: number; rated: number; bests: MythicDungeonBest[] };

/** A character's Mythic+ rating, rank and best run per dungeon this season (null: no timed runs seen). */
export async function characterMythic(region: Region, characterId: number): Promise<CharacterMythic | null> {
  const season = await getMythicSeason(region);
  if (!season) return null;
  const sql = db();
  const [rating] = await sql<{ rank: number; rating: number }[]>`
    SELECT rank, rating FROM mplus_ratings WHERE region = ${region} AND season = ${season.id} AND character_id = ${characterId}`;
  if (!rating) return null;
  const bests = await sql<MythicDungeonBest[]>`
    SELECT b.dungeon, d.name, b.keystone_level AS "keystoneLevel", b.score, b.duration_ms AS "durationMs", b.completed_at AS "completedAt"
    FROM mplus_best b JOIN mplus_dungeons d ON d.id = b.dungeon
    WHERE b.region = ${region} AND b.season = ${season.id} AND b.character_id = ${characterId}
    ORDER BY b.score DESC`;
  return { ...rating, rated: season.rated, bests };
}
