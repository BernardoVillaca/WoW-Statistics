import type { RewardIndex } from "@/lib/blizzard";
import { parseFaction, type Game, type Region } from "@/lib/wow";
import type { Ctx } from "../context";
import { storedSeasons } from "./seasons";

const BRACKET_BY_TYPE: Record<string, string> = {
  ARENA_3v3: "3v3",
  ARENA_2v2: "2v2",
  ARENA_5v5: "5v5",
  BATTLEGROUNDS: "rbg",
  SHUFFLE: "shuffle",
  BLITZ: "blitz",
};

export function bracketFromType(type: string): string {
  return BRACKET_BY_TYPE[type] ?? type.toLowerCase();
}

/** The rating cutoffs Blizzard publishes for each title (current season, every region). */
export async function syncCutoffs(ctx: Ctx): Promise<string> {
  const parts: string[] = [];
  for (const game of ctx.env.GAMES) {
    const { current } = await storedSeasons(ctx, game);
    if (current == null) continue;
    for (const region of ctx.env.REGIONS) parts.push(`${game}/${region}: ${await syncSeasonCutoffs(ctx, game, region, current)}`);
  }
  return parts.join("; ");
}

export async function syncSeasonCutoffs(ctx: Ctx, game: Game, region: Region, season: number): Promise<number> {
  const res = await ctx.api.get<RewardIndex>(region, `/data/wow/pvp-season/${season}/pvp-reward/index`, { kind: "dynamic", game });
  if (!res.data) return 0;
  const now = new Date();
  const rows = (res.data.rewards ?? []).map((reward) => ({
    game,
    region,
    season,
    bracket: bracketFromType(reward.bracket.type),
    achievement_id: reward.achievement.id,
    title: reward.achievement.name ?? "",
    faction: parseFaction(reward.faction?.type),
    spec_id: reward.specialization?.id ?? null,
    rating: reward.rating_cutoff,
    synced_at: now,
  }));
  await ctx.sql.begin(async (tx) => {
    await tx`DELETE FROM cutoffs WHERE game = ${game} AND region = ${region} AND season = ${season}`;
    if (rows.length) await tx`INSERT INTO cutoffs ${tx(rows)}`;
  });
  return rows.length;
}
