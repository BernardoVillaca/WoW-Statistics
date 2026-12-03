import { isGame, isRegion } from "@/lib/wow";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Character models, trimmed and converted once per snapshot by the collector:
 * /renders/<game>-<region>-<characterId>.webp?v=<snapshot time>. The ?v changes with every new
 * snapshot, so the image can be cached for a long time.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const match = /^(retail|classic)-(us|eu)-(\d{1,16})\.webp$/.exec((await params).file);
  if (!match || !isGame(match[1]) || !isRegion(match[2])) return new Response("Not found", { status: 404 });
  const [row] = await db()<{ bytes: Buffer; contentType: string }[]>`
    SELECT bytes, content_type AS "contentType" FROM character_renders
    WHERE game = ${match[1]} AND region = ${match[2]} AND character_id = ${Number(match[3])}`;
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.bytes), {
    headers: { "Content-Type": row.contentType, "Cache-Control": "public, max-age=2592000", "X-Content-Type-Options": "nosniff" },
  });
}
