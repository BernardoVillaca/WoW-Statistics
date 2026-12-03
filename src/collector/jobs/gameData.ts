import type { ClassIndex, RealmIndex, SpecDetail, SpecIndex } from "@/lib/blizzard";
import { resolveIcons } from "@/lib/icons";
import { ensureFactionEmblems } from "../emblems";
import { slugify, specKey, type Game, type Region } from "@/lib/wow";
import { pool, type Ctx } from "../context";
import { getState, setState, staticVersion } from "../state";

/**
 * Classes and specs (with icons, stored locally) and realm names. Classes and specs are only
 * re-read when Blizzard's game-data version changes (a patch); the daily run is then one
 * request per game plus the realm lists.
 */
export async function syncGameData(ctx: Ctx): Promise<string> {
  const parts: string[] = [];
  const emblems = await ensureFactionEmblems(ctx.sql);
  if (emblems) parts.push(`${emblems} faction emblems`);
  for (const game of ctx.env.GAMES) {
    const region = staticRegion(ctx);
    const index = await ctx.api.get<ClassIndex>(region, "/data/wow/playable-class/index", { kind: "static", game });
    if (!index.data) throw new Error(`${game} class index: HTTP ${index.status}`);
    const version = staticVersion(index.data);
    const key = `game-data-version:${game}`;
    const [check] = await ctx.sql<{ ready: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM specs WHERE game = ${game})
        AND NOT EXISTS (SELECT 1 FROM specs WHERE game = ${game} AND (icon_url IS NULL OR icon_url NOT LIKE '/icons/%'))
        AND NOT EXISTS (SELECT 1 FROM classes WHERE game = ${game} AND (icon_url IS NULL OR icon_url NOT LIKE '/icons/%')) AS ready`;
    let summary: string;
    if (version && check?.ready && version === (await getState(ctx, key))) {
      summary = `${game}: classes and specs unchanged (${version})`;
    } else {
      const classes = await syncClasses(ctx, game, index.data);
      const specs = await syncSpecs(ctx, game);
      if (version) await setState(ctx, key, version);
      summary = `${game}: ${classes} classes, ${specs} specs (${version ?? "unknown version"})`;
    }
    let realms = 0;
    for (const r of ctx.env.REGIONS) realms += await syncRealms(ctx, game, r);
    parts.push(`${summary}, ${realms} realms`);
  }
  return parts.join("; ");
}

/** Static data is the same in every region; read it from the first one configured. */
function staticRegion(ctx: Ctx): Region {
  return ctx.env.REGIONS[0] ?? "us";
}

async function syncClasses(ctx: Ctx, game: Game, index: ClassIndex): Promise<number> {
  const icons = await resolveIcons(ctx.sql, ctx.api, game, "class", index.classes.map((c) => c.id), { region: staticRegion(ctx) });
  const rows = index.classes.map((cls) => {
    const name = cls.name ?? `Class ${cls.id}`;
    return { game, id: cls.id, name, slug: slugify(name), icon_url: icons.get(cls.id) ?? null };
  });
  if (!rows.length) return 0;
  await ctx.sql`
    INSERT INTO classes ${ctx.sql(rows)}
    ON CONFLICT (game, id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug,
      icon_url = COALESCE(EXCLUDED.icon_url, classes.icon_url)`;
  return rows.length;
}

async function syncSpecs(ctx: Ctx, game: Game): Promise<number> {
  const region = staticRegion(ctx);
  const index = await ctx.api.get<SpecIndex>(region, "/data/wow/playable-specialization/index", { kind: "static", game });
  if (!index.data) throw new Error(`${game} spec index: HTTP ${index.status}`);
  const details: SpecDetail[] = [];
  await pool(index.data.character_specializations, 6, async (spec) => {
    const detail = await ctx.api.get<SpecDetail>(region, `/data/wow/playable-specialization/${spec.id}`, { kind: "static", game });
    if (detail.data?.playable_class?.name) details.push(detail.data);
  });
  const icons = await resolveIcons(ctx.sql, ctx.api, game, "spec", details.map((d) => d.id), { region });
  const rows = details.map((d) => ({
    game,
    id: d.id,
    class_id: d.playable_class.id,
    name: d.name,
    key: specKey(d.playable_class.name!, d.name),
    role: d.role?.type ?? null,
    icon_url: icons.get(d.id) ?? null,
  }));
  if (!rows.length) return 0;
  await ctx.sql.begin(async (tx) => {
    // A renamed spec would otherwise collide on the (game, key) index.
    await tx`DELETE FROM specs WHERE game = ${game} AND id <> ALL(${rows.map((row) => row.id)})`;
    await tx`
      INSERT INTO specs ${tx(rows)}
      ON CONFLICT (game, id) DO UPDATE SET class_id = EXCLUDED.class_id, name = EXCLUDED.name,
        key = EXCLUDED.key, role = EXCLUDED.role, icon_url = COALESCE(EXCLUDED.icon_url, specs.icon_url)`;
  });
  return rows.length;
}

async function syncRealms(ctx: Ctx, game: Game, region: Region): Promise<number> {
  const index = await ctx.api.get<RealmIndex>(region, "/data/wow/realm/index", { kind: "dynamic", game });
  if (!index.data) throw new Error(`${game} ${region} realm index: HTTP ${index.status}`);
  const rows = index.data.realms.map((realm) => ({ game, region, id: realm.id, slug: realm.slug, name: realm.name }));
  if (!rows.length) return 0;
  await ctx.sql`
    INSERT INTO realms ${ctx.sql(rows)}
    ON CONFLICT (game, region, id) DO UPDATE SET slug = EXCLUDED.slug, name = EXCLUDED.name
    WHERE realms.slug IS DISTINCT FROM EXCLUDED.slug OR realms.name IS DISTINCT FROM EXCLUDED.name`;
  return rows.length;
}
