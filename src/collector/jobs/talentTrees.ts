import { compactTree, parseSpecTreeHref, treeSpellIds, withTreeIcons, type TreeLayout } from "@/lib/armory";
import type { RawTalentTree, TalentTreeIndex } from "@/lib/blizzard";
import { resolveIcons } from "@/lib/icons";
import { pool, type Ctx } from "../context";
import { getState, setState, staticVersion } from "../state";

const VERSION_KEY = "talent-trees-version";

/**
 * Talent tree layouts for every retail spec, with every talent's icon (stored locally) and
 * tooltip text, for the character page. Read once per game patch: the daily run is a single
 * request when nothing changed. Classic has no talent trees in the API.
 */
export async function syncTalentTrees(ctx: Ctx): Promise<string> {
  if (!ctx.env.GAMES.includes("retail")) return "retail not collected";
  const region = ctx.env.REGIONS[0] ?? "us";
  const index = await ctx.api.get<TalentTreeIndex>(region, "/data/wow/talent-tree/index", { kind: "static", game: "retail" });
  if (!index.data) throw new Error(`talent tree index: HTTP ${index.status}`);
  const refs = (index.data.spec_talent_trees ?? []).map((tree) => parseSpecTreeHref(tree.key?.href)).filter((ref) => ref != null);

  const version = staticVersion(index.data);
  const [check] = await ctx.sql<{ stored: number; local: boolean }[]>`
    SELECT count(*) AS stored,
      NOT EXISTS (SELECT 1 FROM talent_trees WHERE game = 'retail' AND data::text LIKE '%render.worldofwarcraft.com%') AS local
    FROM talent_trees WHERE game = 'retail'`;
  if (version && check?.local && (check?.stored ?? 0) >= refs.length && version === (await getState(ctx, VERSION_KEY))) {
    return `unchanged (${version})`;
  }

  const layouts: TreeLayout[] = [];
  await pool(
    refs,
    4,
    async (ref) => {
      const res = await ctx.api.get<RawTalentTree>(region, ref.path, { kind: "static", game: "retail" });
      if (res.data) layouts.push(compactTree(res.data, ref.specId));
    },
    ctx.stopping,
  );

  const spellIds = [...new Set(layouts.flatMap(treeSpellIds))];
  const icons = await resolveIcons(ctx.sql, ctx.api, "retail", "spell", spellIds, { region, concurrency: 8 });

  const now = new Date();
  const rows = layouts.map((layout) => ({
    game: "retail",
    spec_id: layout.specId,
    tree_id: layout.treeId,
    data: ctx.sql.json(withTreeIcons(layout, icons) as unknown as Parameters<typeof ctx.sql.json>[0]),
    fetched_at: now,
  }));
  if (rows.length) {
    await ctx.sql`
      INSERT INTO talent_trees ${ctx.sql(rows)}
      ON CONFLICT (game, spec_id) DO UPDATE SET tree_id = EXCLUDED.tree_id, data = EXCLUDED.data, fetched_at = EXCLUDED.fetched_at`;
  }
  // Only remember the version once every tree made it, so a partial run is retried tomorrow.
  if (version && rows.length === refs.length) await setState(ctx, VERSION_KEY, version);
  const withIcon = spellIds.filter((id) => icons.get(id)).length;
  return `${rows.length} spec trees, ${spellIds.length} talents (${withIcon} with icons) for ${version ?? "unknown version"}`;
}
