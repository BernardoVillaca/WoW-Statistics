import type { AchievementStatistics, CharacterAchievements, PvpBracket } from "./blizzard";
import { parseBoardName, type Bracket, type Faction, type Game } from "./wow";

/**
 * A character's ratings, career bests and PvP achievements, reduced from Blizzard's responses
 * for the character page. Pure functions; descriptions and icons are attached by the collector.
 */

// ── Ratings ─────────────────────────────────────────────────────────────────────────────────

export type BracketRating = {
  /** Blizzard's bracket name: "3v3", "shuffle-monk-mistweaver", "blitz-mage-frost"... */
  key: string;
  bracket: Bracket;
  specId: number | null;
  specName: string | null;
  rating: number;
  played: number;
  won: number;
  lost: number;
  weeklyPlayed: number;
};

/** ".../pvp-bracket/shuffle-monk-mistweaver?namespace=profile-us" -> "shuffle-monk-mistweaver". */
export function bracketKeyFromHref(href: string | undefined): string | null {
  const key = /\/pvp-bracket\/([a-z0-9-]+)/.exec(href ?? "")?.[1] ?? null;
  return key && parseBoardName(key) ? key : null;
}

export function extractBracket(key: string, data: PvpBracket | null): BracketRating | null {
  const parsed = parseBoardName(key);
  if (!parsed || !data || data.rating == null) return null;
  const season = data.season_match_statistics ?? {};
  return {
    key,
    bracket: parsed.bracket,
    specId: data.specialization?.id ?? null,
    specName: data.specialization?.name ?? null,
    rating: data.rating,
    played: season.played ?? 0,
    won: season.won ?? 0,
    lost: season.lost ?? 0,
    weeklyPlayed: data.weekly_match_statistics?.played ?? 0,
  };
}

/** Career-best ratings from the in-game statistics ("Highest 3v3 personal rating"...). */
export type CareerHighs = Partial<Record<"2v2" | "3v3" | "5v5" | "rbg", number>>;

export function extractCareerHighs(raw: AchievementStatistics | null): CareerHighs {
  const out: CareerHighs = {};
  const lines = (raw?.categories ?? []).flatMap((category) => [
    ...(category.statistics ?? []),
    ...(category.sub_categories ?? []).flatMap((sub) => sub.statistics ?? []),
  ]);
  for (const line of lines) {
    const value = line.quantity;
    if (value == null || value <= 0) continue;
    const arena = /^Highest (2v2|3v3|5v5) personal rating$/i.exec(line.name)?.[1]?.toLowerCase() as "2v2" | "3v3" | "5v5" | undefined;
    const key = arena ?? (/^Highest (rated )?battleground rating$/i.test(line.name) ? "rbg" : undefined);
    if (key) out[key] = Math.max(out[key] ?? 0, Math.round(value));
  }
  return out;
}

// ── Achievements ────────────────────────────────────────────────────────────────────────────

export type AchievementRef = { id: number; name: string; completedAt: number; icon?: string | null; description?: string | null };

export type Highlight = {
  key: string;
  label: string;
  /** Achievement whose icon (and, for milestones, description) the tile uses. */
  achievementId: number;
  count: number;
  /** Our own line for counted titles; milestones use Blizzard's description. */
  text: string | null;
  icon?: string | null;
};

export type PvpAchievements = { points: number | null; highlights: Highlight[]; seasonal: AchievementRef[] };

/**
 * The four titles the site tracks, counted across every season: rank one and Gladiator in 3v3,
 * rank one and Legend in Solo Shuffle. Order is the 2x2 grid: 3v3 on the first row.
 */
export const TRACKED_TITLES = [
  { key: "r1", label: "Rank 1", test: /^[A-Z][a-z']+ Gladiator: /, text: "Seasons finished as rank one in 3v3." },
  { key: "gladiator", label: "Gladiator", test: /^Gladiator: /, text: "Seasons finished with the Gladiator title." },
  { key: "r1-solo", label: "Rank 1 Solo", test: /^[A-Z][a-z']+ Legend: /, text: "Seasons finished as rank one in Solo Shuffle." },
  { key: "legend", label: "Legend", test: /^Legend: /, text: "Seasons with the Legend title in Solo Shuffle." },
] as const;

export function isTrackedTitle(name: string): boolean {
  return TRACKED_TITLES.some((title) => title.test.test(name));
}

export function extractPvpAchievements(raw: CharacterAchievements | null): PvpAchievements {
  const done = (raw?.achievements ?? [])
    .filter((a) => a.completed_timestamp && a.achievement?.name && a.achievement.id != null)
    .map((a) => ({ id: a.achievement.id, name: a.achievement.name!, completedAt: a.completed_timestamp! }))
    .sort((a, b) => b.completedAt - a.completedAt);

  const highlights: Highlight[] = [];
  for (const group of TRACKED_TITLES) {
    const matches = done.filter((a) => group.test.test(a.name));
    if (matches.length) highlights.push({ key: group.key, label: group.label, achievementId: matches[0]!.id, count: matches.length, text: group.text });
  }

  return { points: raw?.total_points ?? null, highlights, seasonal: done.filter((a) => isTrackedTitle(a.name)) };
}

/** Which achievements need a description/icon from the static cache. */
export function achievementIds(achievements: PvpAchievements): number[] {
  return [...new Set([...achievements.highlights.map((h) => h.achievementId), ...achievements.seasonal.map((a) => a.id)])];
}

export type CutoffLine = { bracket: string; specId: number | null; faction: Faction | null; rating: number };

/**
 * The rating a player needs for the bracket's top title (Rank 1 on Retail: Gladiator, Legend,
 * Marshal/Warlord, Hero; the season's top title on Classic). Shuffle and Blitz lines are per spec,
 * Blitz and RBG per faction: without the spec or faction there's no line. Null: none published.
 */
export function titleCutoff(cutoffs: CutoffLine[], bracket: string, specId: number | null, faction: Faction | null): number | null {
  let best: number | null = null;
  for (const c of cutoffs) {
    if (c.bracket !== bracket) continue;
    if (c.specId != null && c.specId !== specId) continue;
    if (c.faction != null && c.faction !== faction) continue;
    if (best == null || c.rating > best) best = c.rating;
  }
  return best;
}

/**
 * Short name of a reward cutoff. Retail's API only publishes the rank-one titles (Gladiator,
 * Legend, Marshal/Warlord, Hero); Classic still lists every title.
 */
export function cutoffLabel(game: Game, title: string): string {
  if (game === "retail") return "Rank 1";
  const name = title.replace(/^\[DNT\]\s*/, "").split(/[:(]| - /)[0]!.trim();
  return name === "Hero of the Faction" ? "Hero" : name;
}

/** "Venomous Gladiator: Midnight Season 2" -> "Midnight"; "Duelist: Season 15" -> "Earlier seasons". */
export function expansionOf(title: string): string {
  const after = title.split(": ").slice(1).join(": ");
  const named = /^(.+?) Season \d+/.exec(after)?.[1];
  if (named) return named === "Warlords" ? "Warlords of Draenor" : named;
  if (/^Season \d+/.test(after)) return "Earlier seasons";
  return "Other titles";
}

// ── PvP item level ──────────────────────────────────────────────────────────────────────────

/**
 * In rated PvP, PvP gear is raised to a fixed item level per gear type. Blizzard's API doesn't
 * report it, but every scaled item carries a bonus ID for it:
 *  - Midnight Season 2: 13658 = 344 (Gladiator's/conquest, PvP tier, Gladiator-certified crafted
 *    gear), 13657 = 331 (Aspirant's/honor), 13659 = 331 (Warmonger's/War Mode).
 * Found by comparing the bonus lists of each gear type across ranked players. Items without a
 * marker (PvE gear, last season's PvP gear, shirts and tabards) keep their own level, so an
 * unmapped marker only means the item shows its real level. Add the markers when a season starts.
 */
const PVP_MARKERS: Partial<Record<Game, Record<number, Record<number, number>>>> = {
  retail: { 42: { 13658: 344, 13657: 331, 13659: 331 } },
};

export type PvpMarkers = Record<number, number>;

export function pvpMarkers(game: Game, season: number | null | undefined): PvpMarkers | null {
  return season != null ? PVP_MARKERS[game]?.[season] ?? null : null;
}

/** An item's level in rated PvP, or null when it doesn't scale (it then counts at its own level). */
export function itemPvpLevel(item: { slot: string; bonus?: number[] }, markers: PvpMarkers | null): number | null {
  if (!markers || !scalesInPvp(item.slot)) return null;
  for (const id of item.bonus ?? []) if (markers[id] != null) return markers[id]!;
  return null;
}

/**
 * Average item level as in rated PvP, the way the game counts it: every slot but shirt and
 * tabard, a two-hander counting twice when there's no off-hand. Null without markers.
 */
export function pvpAverageItemLevel(gear: { slot: string; level: number | null; bonus?: number[] }[], markers: PvpMarkers | null): number | null {
  if (!markers) return null;
  const counted = gear.filter((item) => scalesInPvp(item.slot) && item.level != null);
  if (!counted.length) return null;
  const levelOf = (item: (typeof counted)[number]) => itemPvpLevel(item, markers) ?? item.level!;
  const levels = counted.map(levelOf);
  const mainHand = counted.find((item) => item.slot === "MAIN_HAND");
  if (mainHand && !counted.some((item) => item.slot === "OFF_HAND")) levels.push(levelOf(mainHand));
  return Math.floor(levels.reduce((sum, level) => sum + level, 0) / 16);
}

/** Cookie remembering whether item levels show as in rated PvP ("pvp", the default) or "pve". */
export const ILVL_COOKIE = "ilvl";

/** Cosmetic slots (item level 1) don't scale. */
export function scalesInPvp(slot: string): boolean {
  return slot !== "SHIRT" && slot !== "TABARD";
}

// ── Rating tiers ────────────────────────────────────────────────────────────────────────────

/** Rating colour by rank tier: Elite+ orange, Duelist purple, Rival blue, Challenger green. */
export function ratingColor(rating: number): string {
  if (rating >= 2400) return "#ff8000";
  if (rating >= 2100) return "#b768ff";
  if (rating >= 1800) return "#3d9bff";
  if (rating >= 1600) return "#1eff00";
  if (rating >= 1400) return "#e9ecf2";
  return "#8a92a3";
}
