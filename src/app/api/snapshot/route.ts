import { isGame, isRegion } from "@/lib/wow";
import { snapshotReady } from "@/server/snapshot";

export const dynamic = "force-dynamic";

/** Polled by a character page that is still waiting for its first snapshot. Database only. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const game = url.searchParams.get("game");
  const region = url.searchParams.get("region");
  const id = Number(url.searchParams.get("id"));
  if (!isGame(game) || !isRegion(region) || !Number.isSafeInteger(id) || id <= 0) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const ready = await snapshotReady({ game, region, characterId: id });
  return Response.json({ ready }, { headers: { "Cache-Control": "no-store" } });
}
