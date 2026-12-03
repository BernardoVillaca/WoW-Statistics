import type { BlizzardClient, Media } from "./blizzard";
import type { Sql } from "./db";
import type { Game, Region } from "./wow";

export type IconKind = "spell" | "item" | "class" | "spec" | "achievement";

const MEDIA_PATH: Record<IconKind, string> = {
  spell: "spell",
  item: "item",
  class: "playable-class",
  spec: "playable-specialization",
  achievement: "achievement",
};

/** A cached "no icon" is asked about again after this long, in case Blizzard adds one. */
const RETRY_MISSING_DAYS = 30;

/** "https://render.worldofwarcraft.com/us/icons/56/135814.jpg" -> "135814.jpg". */
export function iconFileName(url: string): string | null {
  const name = (url.split("?")[0] ?? "").split("/").pop() ?? "";
  return /^[a-z0-9_.-]{1,120}\.(jpg|jpeg|png)$/i.test(name) ? name.toLowerCase() : null;
}

/** Where the site serves a stored icon. */
export function iconPath(file: string): string {
  return `/icons/${file}`;
}

type Options = { region?: Region; concurrency?: number };

/**
 * Local icon paths (/icons/<file>) for spells, items, classes or specs. Each id costs one media
 * request and each distinct image one download, ever: both are kept (icons, icon_files) and
 * served by the site, so visitors never load anything from Blizzard. Collector only.
 */
export async function resolveIcons(
  sql: Sql,
  api: BlizzardClient,
  game: Game,
  kind: IconKind,
  ids: number[],
  options: Options = {},
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  const out = new Map<number, string | null>();
  if (!unique.length) return out;

  const rows = await sql<{ id: number; url: string | null; file: string | null; stale: boolean }[]>`
    SELECT id, url, file, (url IS NULL AND fetched_at < now() - make_interval(days => ${RETRY_MISSING_DAYS})) AS stale
    FROM icons WHERE game = ${game} AND kind = ${kind} AND id = ANY(${unique})`;
  const known = new Map(rows.map((row) => [row.id, row]));

  const work: number[] = [];
  for (const id of unique) {
    const row = known.get(id);
    if (row?.file) out.set(id, iconPath(row.file));
    else if (row && !row.url && !row.stale) out.set(id, null);
    else work.push(id);
  }
  if (!work.length) return out;

  const region = options.region ?? "us";
  let next = 0;
  const worker = async () => {
    while (next < work.length) {
      const id = work[next++]!;
      try {
        let url = known.get(id)?.url ?? null;
        if (!url) {
          const res = await api.get<Media>(region, `/data/wow/media/${MEDIA_PATH[kind]}/${id}`, { kind: "static", game });
          url = res.data?.assets?.find((asset) => asset.key === "icon")?.value ?? null;
          // Only remember "no icon" for a real 404, not for a failure worth retrying.
          if (!url && res.status !== 404) continue;
        }
        const file = url ? await storeIconFile(sql, url) : null;
        if (url && !file) continue;
        await sql`
          INSERT INTO icons (game, kind, id, url, file, fetched_at) VALUES (${game}, ${kind}, ${id}, ${url}, ${file}, now())
          ON CONFLICT (game, kind, id) DO UPDATE SET url = EXCLUDED.url, file = EXCLUDED.file, fetched_at = EXCLUDED.fetched_at`;
        out.set(id, file ? iconPath(file) : null);
      } catch {
        // Left for the next run.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(options.concurrency ?? 6, work.length) }, worker));
  return out;
}

/** Where named WoW icons live on Blizzard's CDN. */
export const NAMED_ICON_BASE = "https://render.worldofwarcraft.com/us/icons/56/";

/** Stores an image the site serves under /icons/<name>. */
export async function putIconFile(sql: Sql, name: string, contentType: string, bytes: Buffer): Promise<void> {
  await sql`
    INSERT INTO icon_files (name, content_type, bytes, fetched_at) VALUES (${name}, ${contentType}, ${bytes}, now())
    ON CONFLICT (name) DO UPDATE SET content_type = EXCLUDED.content_type, bytes = EXCLUDED.bytes, fetched_at = EXCLUDED.fetched_at`;
}

export async function hasIconFile(sql: Sql, name: string): Promise<boolean> {
  const [row] = await sql`SELECT 1 FROM icon_files WHERE name = ${name}`;
  return Boolean(row);
}

/** Downloads an icon image once (many spells share one); returns its file name. */
async function storeIconFile(sql: Sql, url: string): Promise<string | null> {
  const name = iconFileName(url);
  if (!name) return null;
  const [have] = await sql`SELECT 1 FROM icon_files WHERE name = ${name}`;
  if (have) return name;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  await sql`
    INSERT INTO icon_files (name, content_type, bytes, fetched_at) VALUES (${name}, ${type}, ${bytes}, now())
    ON CONFLICT (name) DO NOTHING`;
  return name;
}
