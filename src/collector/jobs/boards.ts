import type { Leaderboard, LeaderboardIndex } from "@/lib/blizzard";
import { parseBoardName, type Bracket, type Game, type Region } from "@/lib/wow";
import { chunks, pool, type Ctx } from "../context";
import { diffBoard, toRows, type DepartedRow, type StoredRow } from "../diff";
import { syncSeasonCutoffs } from "./cutoffs";
import { storedSeasons } from "./seasons";

type BoardTask = {
  game: Game;
  region: Region;
  season: number;
  name: string;
  bracket: Bracket;
  specId: number | null;
  /** Last-Modified of the copy we have, sent back so an unchanged board costs a 304. */
  lastModified: string | null;
};

export type BoardTotals = {
  boards: number;
  /** Boards Blizzard hasn't republished since our last read (HTTP 304). */
  unchanged: number;
  entries: number;
  changed: number;
  removed: number;
  events: number;
  skipped: string[];
};

/** Re-reads every board of the current season in every configured game and region. */
export async function syncCurrentBoards(ctx: Ctx): Promise<string> {
  const totals = emptyTotals();
  const lines: string[] = [];
  for (const game of ctx.env.GAMES) {
    const { current } = await storedSeasons(ctx, game);
    if (current == null) continue;
    for (const region of ctx.env.REGIONS) {
      if (ctx.stopping()) break;
      const result = await syncSeasonBoards(ctx, game, region, current, { recordEvents: true });
      add(totals, result);
      lines.push(
        `${game}/${region} s${current}: ${result.boards} boards (${result.unchanged} unchanged), ${result.changed} rows changed, ${result.events} games`,
      );
    }
  }
  if (totals.skipped.length) lines.push(`unknown boards skipped: ${[...new Set(totals.skipped)].join(", ")}`);
  return lines.join("; ");
}

/** Takes a final copy of the kept finished seasons, once each. */
export async function syncPastSeasons(ctx: Ctx): Promise<string> {
  const lines: string[] = [];
  for (const game of ctx.env.GAMES) {
    const { past } = await storedSeasons(ctx, game);
    const pending = await ctx.sql<{ id: number }[]>`
      SELECT id FROM seasons WHERE game = ${game} AND id = ANY(${past}) AND final_synced_at IS NULL ORDER BY id DESC`;
    for (const { id } of pending) {
      if (ctx.stopping()) break;
      const totals = emptyTotals();
      for (const region of ctx.env.REGIONS) {
        add(totals, await syncSeasonBoards(ctx, game, region, id, { recordEvents: false }));
        await syncSeasonCutoffs(ctx, game, region, id);
      }
      await ctx.sql`UPDATE seasons SET final_synced_at = now() WHERE game = ${game} AND id = ${id}`;
      lines.push(`${game} s${id}: ${totals.boards} boards, ${totals.entries} entries`);
    }
  }
  return lines.length ? lines.join("; ") : "nothing to do";
}

export async function syncSeasonBoards(
  ctx: Ctx,
  game: Game,
  region: Region,
  season: number,
  options: { recordEvents: boolean },
): Promise<BoardTotals> {
  const totals = emptyTotals();
  const index = await ctx.api.get<LeaderboardIndex>(region, `/data/wow/pvp-season/${season}/pvp-leaderboard/index`, {
    kind: "dynamic",
    game,
  });
  if (!index.data) {
    ctx.log(`${game}/${region} s${season}: no leaderboard index (HTTP ${index.status})`);
    return totals;
  }

  const specIds = new Map(
    (await ctx.sql<{ key: string; id: number }[]>`SELECT key, id FROM specs WHERE game = ${game}`).map((row) => [row.key, row.id]),
  );
  const lastModified = new Map(
    (
      await ctx.sql<{ board: string; last_modified: string | null }[]>`
        SELECT board, last_modified FROM boards WHERE game = ${game} AND region = ${region} AND season = ${season}`
    ).map((row) => [row.board, row.last_modified]),
  );
  const tasks: BoardTask[] = [];
  for (const { name } of index.data.leaderboards ?? []) {
    const parsed = parseBoardName(name);
    if (!parsed) {
      totals.skipped.push(name);
      continue;
    }
    tasks.push({
      game,
      region,
      season,
      name,
      bracket: parsed.bracket,
      specId: parsed.specKey ? specIds.get(parsed.specKey) ?? null : null,
      lastModified: lastModified.get(name) ?? null,
    });
  }

  // Two boards at a time: the limiter paces requests, this only bounds memory (a board is ~2 MB).
  await pool(
    tasks,
    2,
    async (task) => {
      try {
        const result = await syncBoard(ctx, task, options.recordEvents);
        totals.boards++;
        if (result.unchanged) totals.unchanged++;
        totals.entries += result.entries;
        totals.changed += result.changed;
        totals.removed += result.removed;
        totals.events += result.events;
      } catch (err) {
        ctx.log(`board ${task.game}/${task.region} s${task.season} ${task.name} failed: ${(err as Error).message}`);
      }
    },
    ctx.stopping,
  );
  return totals;
}

async function syncBoard(ctx: Ctx, task: BoardTask, recordEvents: boolean) {
  const { game, region, season, name } = task;
  const res = await ctx.api.get<Leaderboard>(
    region,
    `/data/wow/pvp-season/${season}/pvp-leaderboard/${name}`,
    { kind: "dynamic", game },
    { ifModifiedSince: task.lastModified },
  );
  if (res.status === 304) {
    // Not republished since our copy: nothing changed, the copy is simply still current.
    await ctx.sql`
      UPDATE boards SET synced_at = now() WHERE game = ${game} AND region = ${region} AND season = ${season} AND board = ${name}`;
    return { unchanged: true, entries: 0, changed: 0, removed: 0, events: 0 };
  }
  if (!res.data) {
    // Listed in the index but not served (happens briefly around season starts).
    return { unchanged: false, entries: 0, changed: 0, removed: 0, events: 0 };
  }
  // Games are dated by when Blizzard published the board, not when we happened to read it.
  const now = new Date();
  const published = publishedAt(res.lastModified, now);
  const rows = toRows(res.data.entries ?? []);
  // Overall boards repeat the per-spec ones, so their games would be counted twice.
  const keepEvents = recordEvents && !name.endsWith("-overall");
  const classId = task.specId
    ? (await ctx.sql<{ class_id: number }[]>`SELECT class_id FROM specs WHERE game = ${game} AND id = ${task.specId}`)[0]?.class_id ?? null
    : null;

  return ctx.sql.begin(async (tx) => {
    const storedRows = await tx<(StoredRow & { character_id: number })[]>`
      SELECT character_id, rank, rating, played, won, lost, faction FROM entries
      WHERE game = ${game} AND region = ${region} AND season = ${season} AND board = ${name}`;
    const stored = new Map(storedRows.map((row) => [row.character_id, row]));
    const newIds = rows.filter((row) => !stored.has(row.characterId)).map((row) => row.characterId);
    const departedRows = newIds.length
      ? await tx<(DepartedRow & { character_id: number })[]>`
          SELECT character_id, rating, played, won, lost FROM departed_entries
          WHERE game = ${game} AND region = ${region} AND season = ${season} AND board = ${name}
            AND character_id = ANY(${newIds})`
      : [];
    const diff = diffBoard(stored, rows, new Map(departedRows.map((row) => [row.character_id, row])));

    // Characters: insert new ones; only touch existing rows when something actually changed.
    // Sorted by id so two boards sharing players (a spec board and "overall") always lock
    // character rows in the same order and can't deadlock each other.
    diff.upserts.sort((a, b) => a.characterId - b.characterId);
    for (const part of chunks(diff.upserts)) {
      const characters = part.map((row) => ({
        game,
        region,
        id: row.characterId,
        blizzard_id: row.blizzardId,
        name: row.name,
        realm_id: row.realmId,
        realm_slug: row.realmSlug,
        faction: row.faction,
        class_id: classId,
        spec_id: task.specId,
      }));
      await tx`
        INSERT INTO characters ${tx(characters)}
        ON CONFLICT (game, region, id) DO UPDATE SET
          name = EXCLUDED.name,
          realm_id = EXCLUDED.realm_id,
          realm_slug = EXCLUDED.realm_slug,
          faction = COALESCE(EXCLUDED.faction, characters.faction),
          class_id = COALESCE(characters.class_id, EXCLUDED.class_id),
          spec_id = COALESCE(characters.spec_id, EXCLUDED.spec_id),
          updated_at = now()
        WHERE characters.name IS DISTINCT FROM EXCLUDED.name
           OR characters.realm_slug IS DISTINCT FROM EXCLUDED.realm_slug
           OR (EXCLUDED.faction IS NOT NULL AND characters.faction IS DISTINCT FROM EXCLUDED.faction)
           OR (characters.class_id IS NULL AND EXCLUDED.class_id IS NOT NULL)
           OR (characters.spec_id IS NULL AND EXCLUDED.spec_id IS NOT NULL)`;

      const entries = part.map((row) => ({
        game,
        region,
        season,
        board: name,
        character_id: row.characterId,
        rank: row.rank,
        rating: row.rating,
        played: row.played,
        won: row.won,
        lost: row.lost,
        faction: row.faction,
        changed_at: now,
      }));
      await tx`
        INSERT INTO entries ${tx(entries)}
        ON CONFLICT (game, region, season, board, character_id) DO UPDATE SET
          rank = EXCLUDED.rank, rating = EXCLUDED.rating, played = EXCLUDED.played, won = EXCLUDED.won,
          lost = EXCLUDED.lost, faction = EXCLUDED.faction, changed_at = EXCLUDED.changed_at`;
    }

    // Players who dropped off keep their last record, for when they come back.
    for (const part of chunks(diff.removed, 10_000)) {
      await tx`
        INSERT INTO departed_entries (game, region, season, board, character_id, rating, played, won, lost, left_at)
        SELECT game, region, season, board, character_id, rating, played, won, lost, ${now}
        FROM entries
        WHERE game = ${game} AND region = ${region} AND season = ${season} AND board = ${name}
          AND character_id = ANY(${part})
        ON CONFLICT (game, region, season, board, character_id) DO UPDATE SET
          rating = EXCLUDED.rating, played = EXCLUDED.played, won = EXCLUDED.won, lost = EXCLUDED.lost,
          left_at = EXCLUDED.left_at`;
      await tx`
        DELETE FROM entries
        WHERE game = ${game} AND region = ${region} AND season = ${season} AND board = ${name}
          AND character_id = ANY(${part})`;
    }
    for (const part of chunks(diff.returned, 10_000)) {
      await tx`
        DELETE FROM departed_entries
        WHERE game = ${game} AND region = ${region} AND season = ${season} AND board = ${name}
          AND character_id = ANY(${part})`;
    }

    if (keepEvents) {
      for (const part of chunks(diff.events)) {
        const events = part.map((event) => ({
          game,
          region,
          season,
          board: name,
          character_id: event.characterId,
          observed_at: published,
          rating: event.rating,
          rating_delta: event.ratingDelta,
          played_delta: event.playedDelta,
          won_delta: event.wonDelta,
          lost_delta: event.lostDelta,
          rank: event.rank,
        }));
        await tx`INSERT INTO rating_events ${tx(events)}`;
      }
    }

    const board = {
      game,
      region,
      season,
      board: name,
      bracket: task.bracket,
      spec_id: task.specId,
      entry_count: rows.length,
      synced_at: now,
      last_modified: res.lastModified,
      published_at: published,
    };
    await tx`
      INSERT INTO boards ${tx(board)}
      ON CONFLICT (game, region, season, board) DO UPDATE SET
        bracket = EXCLUDED.bracket, spec_id = EXCLUDED.spec_id, entry_count = EXCLUDED.entry_count,
        synced_at = EXCLUDED.synced_at, last_modified = EXCLUDED.last_modified, published_at = EXCLUDED.published_at`;

    return {
      unchanged: false,
      entries: rows.length,
      changed: diff.upserts.length,
      removed: diff.removed.length,
      events: keepEvents ? diff.events.reduce((sum, event) => sum + event.playedDelta, 0) : 0,
    };
  });
}

/**
 * When Blizzard published a board: its Last-Modified header, if it's a sane time (not in the
 * future, not more than a day before we read it). Otherwise the time we read it.
 */
export function publishedAt(lastModified: string | null | undefined, readAt: Date): Date {
  const time = lastModified ? Date.parse(lastModified) : NaN;
  if (!Number.isFinite(time) || time > readAt.getTime() + 60_000 || time < readAt.getTime() - 24 * 3_600_000) return readAt;
  return new Date(time);
}

function emptyTotals(): BoardTotals {
  return { boards: 0, unchanged: 0, entries: 0, changed: 0, removed: 0, events: 0, skipped: [] };
}

function add(into: BoardTotals, from: BoardTotals) {
  into.boards += from.boards;
  into.unchanged += from.unchanged;
  into.entries += from.entries;
  into.changed += from.changed;
  into.removed += from.removed;
  into.events += from.events;
  into.skipped.push(...from.skipped);
}
