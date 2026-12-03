import type { Game, Region } from "./wow";

export type ScopeLike = { game: Game; region: Region; season?: number | null; currentSeason?: number | null };

/**
 * A link that keeps the visitor's game, region and season. Defaults (retail, US, the current
 * season) are left out so the common URL stays short.
 */
export function withScope(path: string, scope: ScopeLike, extra: Record<string, string | number | null | undefined> = {}): string {
  const params = new URLSearchParams();
  if (scope.game !== "retail") params.set("game", scope.game);
  if (scope.region !== "us") params.set("region", scope.region);
  if (scope.season != null && scope.season !== scope.currentSeason) params.set("season", String(scope.season));
  for (const [key, value] of Object.entries(extra)) {
    if (value != null && value !== "") params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function characterHref(game: Game, region: Region, realmSlug: string, name: string): string {
  const path = `/character/${region}/${encodeURIComponent(realmSlug)}/${encodeURIComponent(name.toLowerCase())}`;
  return game === "classic" ? `${path}?game=classic` : path;
}

/** First value of a search param. */
export function param(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function positiveInt(value: string | undefined): number | null {
  if (!value || !/^\d{1,9}$/.test(value)) return null;
  const n = Number(value);
  return n > 0 ? n : null;
}
