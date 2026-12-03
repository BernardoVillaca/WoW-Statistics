import sharp from "sharp";
import type {
  AchievementStatistics,
  CharacterAchievements,
  CharacterEquipment,
  CharacterMedia,
  CharacterPets,
  CharacterProfile,
  CharacterPvpSummary,
  CharacterSpecializations,
  CharacterStatistics,
  PvpBracket,
} from "@/lib/blizzard";
import { DETAILS_VERSION, extractDetails, type CharacterDetails } from "@/lib/details";
import { resolveIcons } from "@/lib/icons";
import { achievementIds, bracketKeyFromHref } from "@/lib/pvp";
import { parseFaction, type Game, type Region } from "@/lib/wow";
import { achievementInfo } from "../achievementInfo";
import { pool, type Ctx } from "../context";
import { accountKey } from "./profiles";

/**
 * Character snapshots: everything a character page shows that isn't a leaderboard row (gear with
 * tooltips, talents, stats, titles, the character model), read from Blizzard once and stored.
 * Pages never call Blizzard; they queue a request in character_requests and this picks it up.
 */

type Target = { game: Game; region: Region; character_id: number; blizzard_id: number; name: string; realm_slug: string };

/** Requests nobody has been waiting on for this long are dropped. */
const REQUEST_TTL_HOURS = 6;
/** Never read the same character twice within this long, whatever is in the queue. */
const MIN_SNAPSHOT_GAP_MINUTES = 10;

export async function processSnapshotRequests(ctx: Ctx, limit = 4): Promise<number> {
  await ctx.sql`DELETE FROM character_requests WHERE requested_at < now() - make_interval(hours => ${REQUEST_TTL_HOURS})`;
  // Requests for characters we don't have can never be served; ones whose snapshot is brand new
  // are already answered.
  await ctx.sql`
    DELETE FROM character_requests r
    WHERE NOT EXISTS (SELECT 1 FROM characters c WHERE c.game = r.game AND c.region = r.region AND c.id = r.character_id)
       OR EXISTS (
         SELECT 1 FROM character_details d
         WHERE d.game = r.game AND d.region = r.region AND d.character_id = r.character_id
           AND d.fetched_at > now() - make_interval(mins => ${MIN_SNAPSHOT_GAP_MINUTES})
           AND (d.data->>'version')::int = ${DETAILS_VERSION})`;
  // requested_at as text: Postgres keeps microseconds, a JS Date only milliseconds, and the
  // delete below must match the exact value it read.
  const targets = await ctx.sql<(Target & { requested_at: string })[]>`
    SELECT r.game, r.region, r.character_id, r.requested_at::text AS requested_at, c.blizzard_id, c.name, c.realm_slug
    FROM character_requests r
    JOIN characters c ON c.game = r.game AND c.region = r.region AND c.id = r.character_id
    ORDER BY r.requested_at
    LIMIT ${limit}`;
  await pool(targets, 4, async (target) => {
    try {
      const outcome = await takeSnapshot(ctx, target);
      if (outcome !== "stored") ctx.log(`snapshot ${target.game}/${target.region} ${target.name}-${target.realm_slug}: ${outcome}`);
    } catch (err) {
      ctx.log(`snapshot ${target.game}/${target.region} ${target.name}-${target.realm_slug}: ${(err as Error).message}`);
    }
    // Done (or failed): either way the page stops waiting. Only remove the request we served,
    // not one made again while we were working.
    await ctx.sql`
      DELETE FROM character_requests
      WHERE game = ${target.game} AND region = ${target.region} AND character_id = ${target.character_id}
        AND requested_at <= ${target.requested_at}::timestamptz`;
  });
  return targets.length;
}

export async function takeSnapshot(ctx: Ctx, target: Target): Promise<"stored" | string> {
  const base = `/profile/wow/character/${encodeURIComponent(target.realm_slug)}/${encodeURIComponent(target.name.toLowerCase())}`;
  const ns = { kind: "profile" as const, game: target.game };
  const get = async <T>(path: string) => {
    await ctx.snapshotLimiter.take();
    return ctx.api.get<T>(target.region, path, ns);
  };
  const [profile, specs, achievements, pvp, equipment, media, statistics, achievementStatistics, pets] = await Promise.all([
    get<CharacterProfile>(base),
    get<CharacterSpecializations>(`${base}/specializations`),
    get<CharacterAchievements>(`${base}/achievements`),
    get<CharacterPvpSummary>(`${base}/pvp-summary`),
    get<CharacterEquipment>(`${base}/equipment`),
    get<CharacterMedia>(`${base}/character-media`),
    get<CharacterStatistics>(`${base}/statistics`),
    get<AchievementStatistics>(`${base}/achievements/statistics`),
    // The account, for alts (Retail only; used only once the profile confirms who this is).
    target.game === "retail" ? get<CharacterPets>(`${base}/collections/pets`) : null,
  ]);
  // Gone, hidden, or the name now belongs to another character: nothing to store.
  if (!profile.data) return `no profile (HTTP ${profile.status})`;
  if (profile.data.id !== target.blizzard_id) return "the name now belongs to another character";

  // Every bracket played this season (also below the top 5,000 the leaderboards stop at).
  const keys = [...new Set((pvp.data?.brackets ?? []).map((b) => bracketKeyFromHref(b.href)).filter((k): k is string => k != null))];
  const brackets = await Promise.all(keys.map(async (key) => ({ key, data: (await get<PvpBracket>(`${base}/pvp-bracket/${key}`)).data })));

  const details = extractDetails({
    profile: profile.data,
    specs: specs.data,
    achievements: achievements.data,
    pvp: pvp.data,
    equipment: equipment.data,
    media: media.data,
    statistics: statistics.data,
    brackets,
    achievementStatistics: achievementStatistics.data,
  });
  await attachIcons(ctx, target, details);
  await attachAchievements(ctx, target, details);

  const now = new Date();
  const renderSource = details.render;
  details.render = null;
  if (renderSource) {
    const stored = await storeRender(ctx, target, renderSource, now).catch((err: Error) => {
      ctx.log(`render ${target.name}-${target.realm_slug}: ${err.message}`);
      return false;
    });
    if (stored) details.render = `/renders/${target.game}-${target.region}-${target.character_id}.webp?v=${now.getTime()}`;
  }

  await ctx.sql`
    INSERT INTO character_details (game, region, character_id, fetched_at, data)
    VALUES (${target.game}, ${target.region}, ${target.character_id}, ${now}, ${ctx.sql.json(details as unknown as Parameters<typeof ctx.sql.json>[0])})
    ON CONFLICT (game, region, character_id) DO UPDATE SET fetched_at = EXCLUDED.fetched_at, data = EXCLUDED.data`;
  const p = profile.data;
  await ctx.sql`
    UPDATE characters SET
      class_id = COALESCE(${p.character_class?.id ?? null}, class_id),
      spec_id = COALESCE(${p.active_spec?.id ?? null}, spec_id),
      faction = COALESCE(${parseFaction(p.faction?.type)}, faction),
      race = ${p.race?.name ?? null}, gender = ${p.gender?.type ?? null}, level = ${p.level ?? null}, guild = ${p.guild?.name ?? null},
      last_login_at = ${p.last_login_timestamp ? new Date(p.last_login_timestamp) : null},
      account_key = ${pets ? accountKey(pets.data) : ctx.sql`account_key`},
      pets_at = ${pets ? ctx.sql`now()` : ctx.sql`pets_at`},
      profile_status = 200, profile_at = now(), updated_at = now()
    WHERE game = ${target.game} AND region = ${target.region} AND id = ${target.character_id}`;
  return "stored";
}

/** Local icon paths for gear, gems and talents, written into the snapshot itself. */
async function attachIcons(ctx: Ctx, target: Target, details: CharacterDetails) {
  const itemIds = details.gear.flatMap((item) => [item.itemId, ...item.gems.map((gem) => gem.itemId)]);
  const spellIds = details.loadouts.flatMap((l) => [...l.pvpTalents, ...l.talents].map((t) => t.spellId ?? 0));
  const [items, spells] = await Promise.all([
    resolveIcons(ctx.sql, ctx.api, target.game, "item", itemIds, { region: target.region }),
    resolveIcons(ctx.sql, ctx.api, target.game, "spell", spellIds, { region: target.region }),
  ]);
  for (const item of details.gear) {
    item.icon = items.get(item.itemId) ?? null;
    for (const gem of item.gems) gem.icon = items.get(gem.itemId) ?? null;
  }
  for (const loadout of details.loadouts) {
    for (const talent of [...loadout.pvpTalents, ...loadout.talents]) talent.icon = talent.spellId != null ? spells.get(talent.spellId) ?? null : null;
  }
}

/** Descriptions and icons for the achievements panel, from the forever cache. */
async function attachAchievements(ctx: Ctx, target: Target, details: CharacterDetails) {
  const info = await achievementInfo(ctx, target.game, target.region, achievementIds(details.achievements));
  for (const highlight of details.achievements.highlights) {
    const found = info.get(highlight.achievementId);
    highlight.icon = found?.icon ?? null;
    // Milestones read Blizzard's own wording ("Earn a 2700 personal rating in the 3v3 bracket...").
    if (highlight.text == null) highlight.text = found?.description ?? null;
  }
  for (const achievement of details.achievements.seasonal) {
    const found = info.get(achievement.id);
    achievement.icon = found?.icon ?? null;
    achievement.description = found?.description ?? null;
  }
}

/**
 * Blizzard's model render is a 1600x1200 transparent PNG (~800 KB) with the character in the
 * middle. Trimmed to the character and saved as WebP it is ~30-60 KB.
 */
async function storeRender(ctx: Ctx, target: Target, url: string, now: Date): Promise<boolean> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return false;
  const input = Buffer.from(await res.arrayBuffer());
  const bytes = await renderToWebp(input);
  await ctx.sql`
    INSERT INTO character_renders (game, region, character_id, content_type, bytes, fetched_at)
    VALUES (${target.game}, ${target.region}, ${target.character_id}, 'image/webp', ${bytes}, ${now})
    ON CONFLICT (game, region, character_id) DO UPDATE SET content_type = EXCLUDED.content_type, bytes = EXCLUDED.bytes, fetched_at = EXCLUDED.fetched_at`;
  return true;
}

export async function renderToWebp(input: Buffer): Promise<Buffer> {
  const trimmed = await sharp(input)
    .trim({ threshold: 1 })
    .toBuffer()
    .catch(() => input);
  return sharp(trimmed).resize({ width: 520, height: 680, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, alphaQuality: 90 }).toBuffer();
}
