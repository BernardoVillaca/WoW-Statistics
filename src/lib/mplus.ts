import type { MythicProfileRun, MythicRun } from "./blizzard";
import { characterKey, parseFaction, type Faction } from "./wow";

/**
 * Mythic+ vocabulary shared by the collector and the site. Blizzard publishes no region ladder;
 * a rating is the sum of a character's best run score in each dungeon of the season.
 */

/** The title goes to the top 0.1% of a region's rated players at the end of the season. */
export const TITLE_SHARE = 0.001;

export type RunCharacter = {
  characterId: number;
  blizzardId: number;
  name: string;
  realmId: number;
  realmSlug: string;
  faction: Faction | null;
  specId: number | null;
};

export type BestRun = {
  characterId: number;
  dungeon: number;
  score: number;
  keystoneLevel: number;
  durationMs: number;
  completedAt: Date;
  specId: number | null;
};

/**
 * One weekly board of one dungeon -> every character on it, and each one's best run there.
 * A character appears once per run; only their best (highest score) is kept.
 */
export function bestRuns(dungeon: number, runs: MythicRun[]): { characters: Map<number, RunCharacter>; best: BestRun[] } {
  const characters = new Map<number, RunCharacter>();
  const best = new Map<number, BestRun>();
  for (const run of runs) {
    const score = run.mythic_rating?.rating;
    if (typeof score !== "number" || !(score > 0) || typeof run.keystone_level !== "number" || typeof run.completed_timestamp !== "number") continue;
    for (const member of run.members ?? []) {
      const p = member.profile;
      if (!p || typeof p.id !== "number" || !p.name || typeof p.realm?.id !== "number" || !p.realm.slug) continue;
      const id = characterKey(p.realm.id, p.id);
      const specId = member.specialization?.id ?? null;
      characters.set(id, {
        characterId: id,
        blizzardId: p.id,
        name: p.name,
        realmId: p.realm.id,
        realmSlug: p.realm.slug,
        faction: parseFaction(member.faction?.type),
        specId,
      });
      const current = best.get(id);
      if (!current || score > current.score) {
        best.set(id, {
          characterId: id,
          dungeon,
          score,
          keystoneLevel: run.keystone_level,
          durationMs: Math.round(run.duration ?? 0),
          completedAt: new Date(run.completed_timestamp),
          specId,
        });
      }
    }
  }
  return { characters, best: [...best.values()] };
}

export type RunMember = { characterId: number; dungeon: number; completedAt: Date; keystoneLevel: number; specId: number | null };

/** One weekly board -> each member of each run that finished at or after `since` (for activity). */
export function recentRunMembers(dungeon: number, runs: MythicRun[], since: number): RunMember[] {
  const out = new Map<string, RunMember>();
  for (const run of runs) {
    if (typeof run.completed_timestamp !== "number" || run.completed_timestamp < since || typeof run.keystone_level !== "number") continue;
    for (const member of run.members ?? []) {
      const p = member.profile;
      if (!p || typeof p.id !== "number" || typeof p.realm?.id !== "number") continue;
      const characterId = characterKey(p.realm.id, p.id);
      out.set(`${characterId}:${run.completed_timestamp}`, {
        characterId,
        dungeon,
        completedAt: new Date(run.completed_timestamp),
        keystoneLevel: run.keystone_level,
        specId: member.specialization?.id ?? null,
      });
    }
  }
  return [...out.values()];
}

/**
 * A character's own Mythic+ profile -> one best run per dungeon. The profile lists the best timed
 * and the best over-time run of each dungeon; the dungeon scores the higher of the two (its
 * map_rating), so that's the run kept, and the score stored is the dungeon's.
 */
export function profileBests(runs: MythicProfileRun[], blizzardId: number): (BestRun & { timed: boolean })[] {
  const byDungeon = new Map<number, BestRun & { timed: boolean; runScore: number }>();
  for (const run of runs) {
    const dungeon = run.dungeon?.id;
    const score = run.map_rating?.rating ?? run.mythic_rating?.rating;
    if (dungeon == null || score == null || run.keystone_level == null || run.completed_timestamp == null) continue;
    const runScore = run.mythic_rating?.rating ?? score;
    const current = byDungeon.get(dungeon);
    if (current && current.runScore >= runScore) continue;
    const me = run.members?.find((m) => m.character?.id === blizzardId || m.profile?.id === blizzardId);
    byDungeon.set(dungeon, {
      characterId: 0,
      dungeon,
      score,
      runScore,
      keystoneLevel: run.keystone_level,
      durationMs: Math.round(run.duration ?? 0),
      completedAt: new Date(run.completed_timestamp),
      specId: me?.specialization?.id ?? null,
      timed: run.is_completed_within_time !== false,
    });
  }
  return [...byDungeon.values()].map(({ runScore: _, ...best }) => best);
}

/** "Mythic+ Dungeons (Midnight Season 2)" -> the season's keystone achievement names. */
export function keystoneAchievementPattern(seasonName: string | null | undefined): RegExp | null {
  const match = /\(([A-Z][\w' ]*?) Season (\d+)\)/.exec(seasonName ?? "");
  if (!match) return null;
  const expansion = match[1]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${expansion} Keystone (Conqueror|Master|Hero|Legend): Season ${match[2]}$`);
}

/** "Attain a Mythic+ Rating of at least 2500 during ..." -> 2500. */
export function achievementRating(description: string | null | undefined): number | null {
  const match = /rating of at least ([\d,]+)/i.exec(description ?? "");
  return match ? Number(match[1]!.replace(/,/g, "")) : null;
}

/** Position of the last player inside the top-0.1% title line, out of `rated` players. */
export function titlePosition(rated: number): number {
  return rated > 0 ? Math.max(1, Math.floor(rated * TITLE_SHARE)) : 0;
}

/** "+24" */
export function keyLabel(level: number | null | undefined): string {
  return level ? `+${level}` : "–";
}
