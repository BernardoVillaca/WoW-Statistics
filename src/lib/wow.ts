/**
 * WoW vocabulary shared by the web app and the collector: game versions, regions, brackets,
 * Blizzard's leaderboard names and the class palette. Pure functions only (no I/O).
 */

export const GAMES = ["retail", "classic"] as const;
export type Game = (typeof GAMES)[number];

export const REGIONS = ["us", "eu"] as const;
export type Region = (typeof REGIONS)[number];

/** Every family of leaderboard Blizzard publishes. */
export const BRACKETS = ["3v3", "2v2", "5v5", "rbg", "shuffle", "blitz"] as const;
export type Bracket = (typeof BRACKETS)[number];

/** Brackets ranked per spec (one board per spec plus an "overall" board). */
export const SOLO_BRACKETS = ["shuffle", "blitz"] as const satisfies readonly Bracket[];
export type SoloBracket = (typeof SOLO_BRACKETS)[number];

/** Team brackets: one board, the player's spec is whatever they last logged out as. */
export const TEAM_BRACKETS = ["3v3", "2v2", "5v5", "rbg"] as const satisfies readonly Bracket[];
export type TeamBracket = (typeof TEAM_BRACKETS)[number];

/** Order of the leaderboard tabs (5v5 only exists on Classic, Shuffle and Blitz only on Retail). */
export const LEADERBOARD_ORDER: Bracket[] = ["3v3", "shuffle", "2v2", "5v5", "blitz", "rbg"];

/** Players in one game, to turn everyone's games into games played: a Shuffle round is 3v3, Blitz 8v8, rated battlegrounds 10v10. */
export const MATCH_PLAYERS: Record<Bracket, number> = { "2v2": 4, "3v3": 6, "5v5": 10, rbg: 20, shuffle: 6, blitz: 16 };

export function isBracket(value: unknown): value is Bracket {
  return typeof value === "string" && (BRACKETS as readonly string[]).includes(value);
}

export const BRACKET_LABEL: Record<Bracket, string> = {
  "3v3": "3v3 Arena",
  "2v2": "2v2 Arena",
  "5v5": "5v5 Arena",
  rbg: "Rated Battlegrounds",
  shuffle: "Solo Shuffle",
  blitz: "Battleground Blitz",
};

export const BRACKET_SHORT: Record<Bracket, string> = {
  "3v3": "3v3",
  "2v2": "2v2",
  "5v5": "5v5",
  rbg: "RBG",
  shuffle: "Shuffle",
  blitz: "Blitz",
};

export const GAME_LABEL: Record<Game, string> = { retail: "Retail", classic: "Classic" };
export const REGION_LABEL: Record<Region, string> = { us: "US", eu: "EU" };

/**
 * Our key for a character. Blizzard's character id is only unique within a realm (different
 * realms reuse ids), so it is combined with the realm id. Stays well below 2^53.
 */
export function characterKey(realmId: number, blizzardId: number): number {
  return realmId * 2 ** 32 + blizzardId;
}

export function isGame(value: unknown): value is Game {
  return typeof value === "string" && (GAMES as readonly string[]).includes(value);
}

export function isRegion(value: unknown): value is Region {
  return typeof value === "string" && (REGIONS as readonly string[]).includes(value);
}

export function isSoloBracket(value: Bracket): value is SoloBracket {
  return value === "shuffle" || value === "blitz";
}

/** Blizzard API namespace, e.g. dynamic-us or profile-classic-eu. */
export function namespace(kind: "static" | "dynamic" | "profile", game: Game, region: Region): string {
  return game === "classic" ? `${kind}-classic-${region}` : `${kind}-${region}`;
}

export function apiHost(region: Region): string {
  return `https://${region}.api.blizzard.com`;
}

export function apiLocale(region: Region): string {
  return region === "eu" ? "en_GB" : "en_US";
}

/** "Death Knight" -> "deathknight", "Beast Mastery" -> "beastmastery" (Blizzard's board naming). */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z]/g, "");
}

/** "deathknight-blood": the spec key used in Blizzard's board names and our URLs. */
export function specKey(className: string, specName: string): string {
  return `${slugify(className)}-${slugify(specName)}`;
}

export type ParsedBoard = {
  bracket: Bracket;
  /** "deathknight-blood" for per-spec boards, null for team boards and "overall". */
  specKey: string | null;
};

/**
 * Blizzard's leaderboard names: "3v3", "2v2", "5v5", "rbg", "shuffle-overall",
 * "shuffle-mage-frost", "blitz-overall", "blitz-demonhunter-devourer". Unknown names give null
 * so a new bracket never breaks the collector; it is skipped and logged instead.
 */
export function parseBoardName(name: string): ParsedBoard | null {
  if (name === "3v3" || name === "2v2" || name === "5v5" || name === "rbg") {
    return { bracket: name, specKey: null };
  }
  const match = /^(shuffle|blitz)-([a-z]+(?:-[a-z]+)?)$/.exec(name);
  if (!match) return null;
  const bracket = match[1] as SoloBracket;
  const rest = match[2]!;
  if (rest === "overall") return { bracket, specKey: null };
  if (!rest.includes("-")) return null;
  return { bracket, specKey: rest };
}

/** The board to show for a bracket: team brackets have one, solo brackets default to overall. */
export function boardName(bracket: Bracket, spec: string | null = null): string {
  if (bracket === "shuffle" || bracket === "blitz") return `${bracket}-${spec ?? "overall"}`;
  return bracket;
}

/** Official class colours, keyed by playable-class id. */
export const CLASS_COLOR: Record<number, string> = {
  1: "#C69B6D", // Warrior
  2: "#F48CBA", // Paladin
  3: "#AAD372", // Hunter
  4: "#FFF468", // Rogue
  5: "#FFFFFF", // Priest
  6: "#C41E3A", // Death Knight
  7: "#2E8FFF", // Shaman (official #0070DD is too dark to read on this background)
  8: "#3FC7EB", // Mage
  9: "#8788EE", // Warlock
  10: "#00FF98", // Monk
  11: "#FF7C0A", // Druid
  12: "#A330C9", // Demon Hunter
  13: "#33937F", // Evoker
};

export const UNKNOWN_CLASS_COLOR = "#8890a0";

export function classColor(classId: number | null | undefined): string {
  return (classId != null && CLASS_COLOR[classId]) || UNKNOWN_CLASS_COLOR;
}

export const ROLES = ["melee", "ranged", "healer", "tank"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { melee: "Melee", ranged: "Ranged", healer: "Healers", tank: "Tanks" };

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Damage specs that fight at range. Blizzard only says DAMAGE, so this is ours to keep up to date. */
const RANGED_SPECS = new Set([
  "druid-balance",
  "hunter-beastmastery",
  "hunter-marksmanship",
  "mage-arcane",
  "mage-fire",
  "mage-frost",
  "priest-shadow",
  "shaman-elemental",
  "warlock-affliction",
  "warlock-demonology",
  "warlock-destruction",
  "evoker-devastation",
  "evoker-augmentation",
  "demonhunter-devourer",
]);

export function specRole(game: Game, spec: { key: string; role: string | null }): Role | null {
  if (spec.role === "HEALER") return "healer";
  if (spec.role === "TANK") return "tank";
  if (spec.role !== "DAMAGE") return null;
  // Survival only became a melee spec in Legion.
  return RANGED_SPECS.has(spec.key) || (game === "classic" && spec.key === "hunter-survival") ? "ranged" : "melee";
}

export type Faction = "ALLIANCE" | "HORDE";

/**
 * Faction emblems on a transparent background: cut once by the collector out of WoW's own
 * ui_allianceicon / ui_hordeicon icons (see collector/emblems.ts), served at /icons/<file>.
 */
export const FACTION_ICON: Record<Faction, string> = {
  ALLIANCE: "faction-alliance.png",
  HORDE: "faction-horde.png",
};

export const FACTION_LABEL: Record<Faction, string> = { ALLIANCE: "Alliance", HORDE: "Horde" };

/**
 * Race portraits: WoW's own icons (downloaded once by the collector, served at /icons/<file>).
 * The original races have one per gender; allied races one for both. Kul Tiran and Haranir
 * have none on Blizzard's CDN, so they show an empty slot.
 */
const RACE_ICON: Record<string, string | { male: string; female: string }> = {
  human: "race_human",
  orc: "race_orc",
  dwarf: "race_dwarf",
  undead: "race_undead",
  tauren: "race_tauren",
  gnome: "race_gnome",
  troll: "race_troll",
  goblin: "race_goblin",
  draenei: "race_draenei",
  worgen: "race_worgen",
  nightelf: "achievement_character_nightelf",
  bloodelf: "achievement_character_bloodelf",
  pandaren: { male: "achievement_character_pandaren_female.jpg", female: "achievement_character_pandaren_female.jpg" },
  nightborne: { male: "achievement_alliedrace_nightborne.jpg", female: "achievement_alliedrace_nightborne.jpg" },
  highmountaintauren: { male: "achievement_alliedrace_highmountaintauren.jpg", female: "achievement_alliedrace_highmountaintauren.jpg" },
  voidelf: { male: "achievement_alliedrace_voidelf.jpg", female: "achievement_alliedrace_voidelf.jpg" },
  lightforgeddraenei: { male: "achievement_alliedrace_lightforgeddraenei.jpg", female: "achievement_alliedrace_lightforgeddraenei.jpg" },
  zandalaritroll: { male: "achievement_alliedrace_zandalaritroll.jpg", female: "achievement_alliedrace_zandalaritroll.jpg" },
  darkirondwarf: { male: "achievement_alliedrace_darkirondwarf.jpg", female: "achievement_alliedrace_darkirondwarf.jpg" },
  vulpera: { male: "achievement_alliedrace_vulpera.jpg", female: "achievement_alliedrace_vulpera.jpg" },
  magharorc: { male: "achievement_alliedrace_magharorc.jpg", female: "achievement_alliedrace_magharorc.jpg" },
  mechagnome: { male: "achievement_alliedrace_mechagnome.jpg", female: "achievement_alliedrace_mechagnome.jpg" },
  dracthyr: { male: "ui_dracthyr.jpg", female: "ui_dracthyr.jpg" },
  earthen: { male: "achievement_zone_isleofdorn.jpg", female: "achievement_zone_isleofdorn.jpg" },
};

/** "Highmountain Tauren" + "MALE" -> "achievement_alliedrace_highmountaintauren.jpg". */
export function raceIconFile(race: string | null | undefined, gender: string | null | undefined): string | null {
  if (!race) return null;
  const entry = RACE_ICON[slugify(race)];
  if (!entry) return null;
  const female = gender === "FEMALE";
  if (typeof entry === "string") return `${entry}_${female ? "female" : "male"}.jpg`;
  return female ? entry.female : entry.male;
}

/** Every race icon file, for the collector to download once. */
export const RACE_ICON_FILES: string[] = [
  ...new Set(
    Object.values(RACE_ICON).flatMap((entry) => (typeof entry === "string" ? [`${entry}_male.jpg`, `${entry}_female.jpg`] : [entry.male, entry.female])),
  ),
];

export function parseFaction(value: unknown): Faction | null {
  return value === "ALLIANCE" || value === "HORDE" ? value : null;
}

/**
 * Seasonal PvP titles worth showing on a profile: "Gladiator: Legion Season 3",
 * "Venomous Gladiator: Midnight Season 2", "Legend: ...", "Hero of the Horde: Venomous",
 * "Duelist: Season 15". Leaves out mounts ("Vindictive Gladiator's Storm Dragon") and look-alikes
 * ("Keystone Challenger", "Heroic: Warlord Zon'ozz", "Collector: Warlord's Branding Irons").
 */
const PVP_TITLE =
  /^(?:[A-Z][a-z]+ )?(?:Gladiator|Legend|Strategist|Duelist|Rival(?: I{1,3})?|Challenger(?: I{1,3})?|Combatant(?: I{1,3})?|Elite|Marshal|Warlord): \S/;
const PVP_HERO = /^Hero of the (?:Alliance|Horde): \S/;

export function isPvpTitle(achievementName: string): boolean {
  return PVP_TITLE.test(achievementName) || PVP_HERO.test(achievementName);
}

/** Rough importance for sorting titles: rank-one titles first, then Gladiator, Legend, ... */
export function pvpTitleWeight(achievementName: string): number {
  const name = achievementName.split(":")[0] ?? achievementName;
  if (/^[A-Z][a-z]+ (Gladiator|Legend|Strategist|Marshal|Warlord)$/.test(name)) return 0;
  if (name.startsWith("Hero of the")) return 1;
  if (name === "Gladiator") return 2;
  if (name === "Legend" || name === "Strategist") return 3;
  if (name === "Elite") return 4;
  if (name === "Duelist") return 5;
  if (name.startsWith("Rival")) return 6;
  if (name.startsWith("Challenger")) return 7;
  return 8;
}
