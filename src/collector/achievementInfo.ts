import type { AchievementDetail } from "@/lib/blizzard";
import { resolveIcons } from "@/lib/icons";
import type { Game, Region } from "@/lib/wow";
import { pool, type Ctx } from "./context";

export type AchievementInfo = { description: string | null; icon: string | null };

/**
 * Achievement description and icon, read from Blizzard once per achievement and kept forever
 * (achievement_info). The catalog job fills in every PvP achievement up front; snapshots only
 * ever fetch the odd one it didn't know.
 */
export async function achievementInfo(ctx: Ctx, game: Game, region: Region, ids: number[]): Promise<Map<number, AchievementInfo>> {
  const out = new Map<number, AchievementInfo>();
  const unique = [...new Set(ids)];
  if (!unique.length) return out;
  const rows = await ctx.sql<{ id: number; description: string | null; icon: string | null }[]>`
    SELECT id, description, icon FROM achievement_info WHERE game = ${game} AND id = ANY(${unique})`;
  for (const row of rows) out.set(row.id, { description: row.description, icon: row.icon });
  const missing = unique.filter((id) => !out.has(id));
  if (!missing.length) return out;

  const icons = await resolveIcons(ctx.sql, ctx.api, game, "achievement", missing, { region, concurrency: 8 });
  const found: { game: Game; id: number; name: string; description: string | null; icon: string | null; fetched_at: Date }[] = [];
  await pool(
    missing,
    8,
    async (id) => {
      const res = await ctx.api.get<AchievementDetail>(region, `/data/wow/achievement/${id}`, { kind: "static", game });
      if (!res.data && res.status !== 404) return; // a hiccup: try again next time
      const entry = { description: res.data?.description?.trim() || null, icon: icons.get(id) ?? null };
      out.set(id, entry);
      found.push({ game, id, name: res.data?.name ?? "", ...entry, fetched_at: new Date() });
    },
    ctx.stopping,
  );
  for (let i = 0; i < found.length; i += 1000) {
    const part = found.slice(i, i + 1000);
    await ctx.sql`
      INSERT INTO achievement_info ${ctx.sql(part)}
      ON CONFLICT (game, id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, icon = EXCLUDED.icon, fetched_at = EXCLUDED.fetched_at`;
  }
  return out;
}
