import { extractGear, extractLoadouts, extractStats, renderUrl, type CharacterStats, type GearItem, type SpecLoadout } from "./armory";
import type {
  AchievementStatistics,
  CharacterAchievements,
  CharacterEquipment,
  CharacterMedia,
  CharacterProfile,
  CharacterPvpSummary,
  CharacterSpecializations,
  CharacterStatistics,
  PvpBracket,
} from "./blizzard";
import { extractBracket, extractCareerHighs, extractPvpAchievements, type BracketRating, type CareerHighs, type PvpAchievements } from "./pvp";

/**
 * A character snapshot: everything a character page shows beyond leaderboard rows, as stored in
 * character_details by the collector. Bump DETAILS_VERSION when the shape changes: older copies
 * are then re-read when someone opens the page.
 */
export const DETAILS_VERSION = 4;

export type CharacterDetails = {
  version: number;
  activeTitle: string | null;
  honorLevel: number | null;
  honorableKills: number | null;
  itemLevel: number | null;
  /** Local URL of the stored model render (set by the collector), or Blizzard's before that. */
  render: string | null;
  gear: GearItem[];
  stats: CharacterStats | null;
  /** Every spec the character has a loadout for; the active one first. */
  loadouts: SpecLoadout[];
  /** Current rating in every bracket the character has played this season. */
  ratings: BracketRating[];
  careerHighs: CareerHighs;
  achievements: PvpAchievements;
};

export type DetailSources = {
  profile: CharacterProfile;
  specs: CharacterSpecializations | null;
  achievements: CharacterAchievements | null;
  pvp: CharacterPvpSummary | null;
  equipment: CharacterEquipment | null;
  media: CharacterMedia | null;
  statistics: CharacterStatistics | null;
  brackets: { key: string; data: PvpBracket | null }[];
  achievementStatistics: AchievementStatistics | null;
};

export function extractDetails(sources: DetailSources): CharacterDetails {
  const { profile, specs, achievements, pvp, equipment, media, statistics } = sources;
  return {
    version: DETAILS_VERSION,
    activeTitle: profile.active_title?.display_string?.replace("{name}", profile.name) ?? null,
    honorLevel: pvp?.honor_level ?? null,
    honorableKills: pvp?.honorable_kills ?? null,
    itemLevel: profile.equipped_item_level ?? null,
    render: renderUrl(media).render,
    gear: extractGear(equipment),
    stats: extractStats(statistics),
    loadouts: extractLoadouts(specs),
    ratings: sources.brackets
      .map((b) => extractBracket(b.key, b.data))
      .filter((r): r is BracketRating => r != null)
      .sort((a, b) => b.rating - a.rating),
    careerHighs: extractCareerHighs(sources.achievementStatistics),
    achievements: extractPvpAchievements(achievements),
  };
}
