import "server-only";
import { param, positiveInt } from "@/lib/urls";
import { isGame, isRegion, type Game, type Region } from "@/lib/wow";
import { getSeasons, type Scope, type SeasonRow } from "./queries";

export type SearchParams = Record<string, string | string[] | undefined>;

export type ResolvedScope = Scope & { seasons: SeasonRow[]; seasonName: string | null };

/**
 * Game, region and season from the URL. Unknown values fall back to retail, US and the
 * current season. Returns null while the collector hasn't stored a season yet.
 */
export async function resolveScope(searchParams: SearchParams): Promise<ResolvedScope | null> {
  const gameParam = param(searchParams.game);
  const regionParam = param(searchParams.region);
  const game: Game = isGame(gameParam) ? gameParam : "retail";
  const region: Region = isRegion(regionParam) ? regionParam : "us";
  const seasons = await getSeasons(game);
  const current = seasons.find((season) => season.isCurrent) ?? seasons[0];
  if (!current) return null;
  const wanted = positiveInt(param(searchParams.season));
  const season = seasons.find((s) => s.id === wanted) ?? current;
  return { game, region, season: season.id, currentSeason: current.id, seasons, seasonName: season.name };
}
