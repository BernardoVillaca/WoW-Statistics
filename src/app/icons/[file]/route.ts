import { db } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Icons the collector downloaded once from Blizzard and stored: served from here so visitors
 * never load anything from Blizzard. A file never changes, so browsers and Cloudflare keep it
 * for a year.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!/^[a-z0-9_.-]{1,120}$/.test(file)) return new Response("Not found", { status: 404 });
  const [row] = await db()<{ bytes: Buffer; contentType: string }[]>`
    SELECT bytes, content_type AS "contentType" FROM icon_files WHERE name = ${file}`;
  if (!row) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  return new Response(new Uint8Array(row.bytes), {
    headers: {
      "Content-Type": row.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
