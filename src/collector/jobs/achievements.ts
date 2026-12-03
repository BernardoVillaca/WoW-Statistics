import { achievementInfo } from "../achievementInfo";
import type { Ctx } from "../context";
import { getState, setState, staticVersion } from "../state";

type Category = { id: number; name: string; achievements?: { id: number }[]; subcategories?: { id: number; name: string }[] };
type CategoryIndex = { root_categories?: { id: number; name: string }[] };

/** Where Blizzard files PvP achievements: the PvP root (with Arena and Rated Battleground) and
 *  the PvP sections of Feats of Strength (seasonal titles) and Legacy. */
const ROOTS = ["Player vs. Player", "Feats of Strength", "Legacy"];
const PVP_SUBCATEGORIES = new Set(["Arena", "Rated Battleground", "Player vs. Player"]);

/**
 * Every PvP achievement's description and icon, read once per game patch (a single request a
 * day otherwise), so a character's achievements panel never waits on Blizzard.
 */
export async function syncAchievementCatalog(ctx: Ctx): Promise<string> {
  const parts: string[] = [];
  for (const game of ctx.env.GAMES) {
    const region = ctx.env.REGIONS[0] ?? "us";
    const index = await ctx.api.get<CategoryIndex>(region, "/data/wow/achievement-category/index", { kind: "static", game });
    if (!index.data) {
      parts.push(`${game}: no achievement categories (HTTP ${index.status})`);
      continue;
    }
    const version = staticVersion(index.data);
    const key = `achievement-catalog-version:${game}`;
    if (version && version === (await getState(ctx, key))) {
      parts.push(`${game}: unchanged (${version})`);
      continue;
    }

    const ids = new Set<number>();
    for (const root of (index.data.root_categories ?? []).filter((c) => ROOTS.includes(c.name))) {
      const category = await ctx.api.get<Category>(region, `/data/wow/achievement-category/${root.id}`, { kind: "static", game });
      if (!category.data) continue;
      if (root.name === "Player vs. Player") for (const a of category.data.achievements ?? []) ids.add(a.id);
      for (const sub of (category.data.subcategories ?? []).filter((s) => PVP_SUBCATEGORIES.has(s.name))) {
        const child = await ctx.api.get<Category>(region, `/data/wow/achievement-category/${sub.id}`, { kind: "static", game });
        for (const a of child.data?.achievements ?? []) ids.add(a.id);
      }
    }
    const info = await achievementInfo(ctx, game, region, [...ids]);
    if (version && info.size === ids.size) await setState(ctx, key, version);
    parts.push(`${game}: ${ids.size} PvP achievements (${[...info.values()].filter((i) => i.icon).length} with icons) for ${version ?? "unknown version"}`);
  }
  return parts.join("; ");
}
