import type { LeaderboardEntry } from "@/lib/blizzard";
import { characterKey, parseFaction, type Faction } from "@/lib/wow";

/** A board row as we store it. */
export type BoardRow = {
  /** characterKey(realmId, blizzardId) */
  characterId: number;
  blizzardId: number;
  name: string;
  realmId: number;
  realmSlug: string;
  rank: number;
  rating: number;
  played: number;
  won: number;
  lost: number;
  faction: Faction | null;
};

/** What we already have for a board, keyed by character id. */
export type StoredRow = { rank: number; rating: number; played: number; won: number; lost: number; faction: string | null };

export type RatingEvent = {
  characterId: number;
  rating: number;
  ratingDelta: number;
  playedDelta: number;
  wonDelta: number;
  lostDelta: number;
  rank: number;
};

/**
 * Blizzard entries -> rows. Drops malformed entries and repeats of the same character (overall
 * boards list a player once per spec; the first, best one is kept).
 */
export function toRows(entries: LeaderboardEntry[]): BoardRow[] {
  const seen = new Set<number>();
  const rows: BoardRow[] = [];
  for (const entry of entries) {
    const character = entry.character;
    if (!character || typeof character.id !== "number" || !character.name || !character.realm?.slug) continue;
    if (typeof character.realm.id !== "number") continue;
    const key = characterKey(character.realm.id, character.id);
    if (seen.has(key)) continue;
    seen.add(key);
    const stats = entry.season_match_statistics ?? {};
    rows.push({
      characterId: key,
      blizzardId: character.id,
      name: character.name,
      realmId: character.realm.id,
      realmSlug: character.realm.slug,
      rank: entry.rank,
      rating: entry.rating,
      played: stats.played ?? 0,
      won: stats.won ?? 0,
      lost: stats.lost ?? 0,
      faction: parseFaction(entry.faction?.type),
    });
  }
  return rows;
}

/** The last record of a player who dropped off the board. */
export type DepartedRow = { rating: number; played: number; won: number; lost: number };

export type BoardDiff = {
  /** New rows and rows whose rank, rating, record or faction moved. */
  upserts: BoardRow[];
  /** Characters no longer on the board. */
  removed: number[];
  /** Characters back on the board after dropping off it (their departed record is used up). */
  returned: number[];
  /** Games played between the two reads: players on both, and players back from off the board. */
  events: RatingEvent[];
};

/**
 * Compares the stored board with a fresh read. Only rows that changed are rewritten, so a
 * 10-minute sync of a quiet board costs almost nothing. A games-played count that went down
 * (a Blizzard-side reset) is treated as a change but never as negative activity. Players who
 * fall out of the published top and come back are compared with their record from when they
 * left, so the games they played in between still count.
 */
export function diffBoard(stored: Map<number, StoredRow>, fresh: BoardRow[], departed: Map<number, DepartedRow> = new Map()): BoardDiff {
  const upserts: BoardRow[] = [];
  const events: RatingEvent[] = [];
  const returned: number[] = [];
  const present = new Set<number>();

  for (const row of fresh) {
    present.add(row.characterId);
    const before = stored.get(row.characterId);
    if (!before) {
      upserts.push(row);
      const left = departed.get(row.characterId);
      if (left) {
        returned.push(row.characterId);
        const event = eventBetween(left, row);
        if (event) events.push(event);
      }
      continue;
    }
    const changed =
      before.rank !== row.rank ||
      before.rating !== row.rating ||
      before.played !== row.played ||
      before.won !== row.won ||
      before.lost !== row.lost ||
      before.faction !== row.faction;
    if (changed) upserts.push(row);
    const event = eventBetween(before, row);
    if (event) events.push(event);
  }

  const removed: number[] = [];
  for (const id of stored.keys()) if (!present.has(id)) removed.push(id);
  return { upserts, removed, returned, events };
}

function eventBetween(before: DepartedRow, row: BoardRow): RatingEvent | null {
  const playedDelta = row.played - before.played;
  if (playedDelta <= 0) return null;
  return {
    characterId: row.characterId,
    rating: row.rating,
    ratingDelta: row.rating - before.rating,
    playedDelta,
    wonDelta: Math.max(0, row.won - before.won),
    lostDelta: Math.max(0, row.lost - before.lost),
    rank: row.rank,
  };
}
