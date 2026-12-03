import "server-only";
import { DETAILS_VERSION, type CharacterDetails } from "@/lib/details";
import type { Game, Region } from "@/lib/wow";
import { db } from "./db";

/**
 * Character snapshots for the character page. The website never calls Blizzard: it reads the
 * snapshot the collector stored, and when there is none (or it's over a day old) it queues a
 * request the collector picks up within seconds (LISTEN/NOTIFY).
 */

/** A snapshot younger than this is shown as is; older ones are shown while a refresh is queued. */
const FRESH_MS = 24 * 3_600_000;
/** First view of a character: how long the page waits for the collector before rendering. */
const FIRST_VIEW_WAIT_MS = 9_000;
const POLL_MS = 250;

type Target = { game: Game; region: Region; characterId: number };
export type Snapshot = { details: CharacterDetails | null; fetchedAt: Date | null; pending: boolean };

async function read(target: Target) {
  const [row] = await db()<{ data: CharacterDetails; fetchedAt: Date }[]>`
    SELECT data, fetched_at AS "fetchedAt" FROM character_details
    WHERE game = ${target.game} AND region = ${target.region} AND character_id = ${target.characterId}`;
  // Copies stored in an older shape count as missing.
  return row?.data?.version === DETAILS_VERSION ? row : undefined;
}

async function isQueued(target: Target): Promise<boolean> {
  const [row] = await db()`
    SELECT 1 FROM character_requests WHERE game = ${target.game} AND region = ${target.region} AND character_id = ${target.characterId}`;
  return Boolean(row);
}

export async function requestSnapshot(target: Target): Promise<void> {
  const sql = db();
  await sql`
    INSERT INTO character_requests (game, region, character_id, requested_at)
    VALUES (${target.game}, ${target.region}, ${target.characterId}, now())
    ON CONFLICT (game, region, character_id) DO NOTHING`;
  await sql`SELECT pg_notify('character_requests', '')`;
}

export async function getSnapshot(target: Target): Promise<Snapshot> {
  const stored = await read(target);
  if (stored && Date.now() - stored.fetchedAt.getTime() < FRESH_MS) return { details: stored.data, fetchedAt: stored.fetchedAt, pending: false };

  await requestSnapshot(target);
  // Stale: show it now, the refresh lands for the next visitor.
  if (stored) return { details: stored.data, fetchedAt: stored.fetchedAt, pending: true };

  // Never seen: wait for the collector, so the page usually renders complete.
  const deadline = Date.now() + FIRST_VIEW_WAIT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const fresh = await read(target);
    if (fresh) return { details: fresh.data, fetchedAt: fresh.fetchedAt, pending: false };
    // Served but nothing stored: Blizzard has no profile (hidden, renamed or deleted).
    if (!(await isQueued(target))) return { details: null, fetchedAt: null, pending: false };
  }
  return { details: null, fetchedAt: null, pending: true };
}

/** For the waiting page's poller: is the snapshot there yet? */
export async function snapshotReady(target: Target): Promise<boolean> {
  return Boolean(await read(target)) || !(await isQueued(target));
}
