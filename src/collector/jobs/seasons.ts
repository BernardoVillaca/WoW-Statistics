import type { SeasonDetail, SeasonIndex } from "@/lib/blizzard";
import type { Game } from "@/lib/wow";
import type { Ctx } from "../context";

/** Which season is current, plus names and start dates for it and the kept past seasons. */
export async function syncSeasons(ctx: Ctx): Promise<string> {
  const parts: string[] = [];
  for (const game of ctx.env.GAMES) {
    const region = ctx.env.REGIONS[0] ?? "us";
    const index = await ctx.api.get<SeasonIndex>(region, "/data/wow/pvp-season/index", { kind: "dynamic", game });
    if (!index.data) throw new Error(`${game} season index: HTTP ${index.status}`);
    const ids = index.data.seasons.map((season) => season.id).sort((a, b) => a - b);
    const current = index.data.current_season?.id ?? ids.at(-1);
    if (current == null) continue;
    const kept = keptSeasons(ids, current, ctx.env.PAST_SEASONS);
    const rows: { game: Game; id: number; name: string; starts_at: Date | null; is_current: boolean }[] = [];
    for (const id of kept) {
      const detail = await ctx.api.get<SeasonDetail>(region, `/data/wow/pvp-season/${id}`, { kind: "dynamic", game });
      rows.push({
        game,
        id,
        name: cleanSeasonName(detail.data?.season_name ?? null, game, id),
        starts_at: detail.data?.season_start_timestamp ? new Date(detail.data.season_start_timestamp) : null,
        is_current: id === current,
      });
    }
    await ctx.sql.begin(async (tx) => {
      await tx`UPDATE seasons SET is_current = false WHERE game = ${game} AND id <> ${current} AND is_current`;
      await tx`
        INSERT INTO seasons ${tx(rows)}
        ON CONFLICT (game, id) DO UPDATE SET name = EXCLUDED.name, starts_at = EXCLUDED.starts_at,
          is_current = EXCLUDED.is_current`;
    });
    parts.push(`${game}: current ${current}, kept ${kept.join(",")}`);
  }
  return parts.join("; ");
}

/** The current season and the `past` seasons before it. */
export function keptSeasons(ids: number[], current: number, past: number): number[] {
  const older = ids.filter((id) => id < current).slice(-past);
  return [...(past > 0 ? older : []), current];
}

/** "Player vs. Player (Midnight Season 2)" -> "Midnight Season 2"; Classic has no names. */
export function cleanSeasonName(raw: string | null, game: Game, id: number): string {
  const inner = raw ? /\(([^)]+)\)/.exec(raw)?.[1] ?? raw : null;
  if (inner?.trim()) return inner.trim();
  return game === "classic" ? `Classic Season ${id}` : `Season ${id}`;
}

export type GameSeasons = { game: Game; current: number | null; past: number[] };

/** Seasons as stored: the current one and the finished ones we keep. */
export async function storedSeasons(ctx: Ctx, game: Game): Promise<GameSeasons> {
  const rows = await ctx.sql<{ id: number; is_current: boolean }[]>`
    SELECT id, is_current FROM seasons WHERE game = ${game} ORDER BY id`;
  const current = rows.find((row) => row.is_current)?.id ?? null;
  const past = rows.filter((row) => !row.is_current && (current == null || row.id < current)).map((row) => row.id);
  return { game, current, past: past.slice(-ctx.env.PAST_SEASONS) };
}
