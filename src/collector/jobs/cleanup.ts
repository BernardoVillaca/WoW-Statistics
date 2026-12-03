import type { Ctx } from "../context";
import { RUNS_KEPT_DAYS } from "./mplus";
import { storedSeasons } from "./seasons";

/** Drops rating changes past retention, stale profile caches and seasons we no longer keep. */
export async function cleanup(ctx: Ctx): Promise<string> {
  const events = await ctx.sql`
    DELETE FROM rating_events WHERE observed_at < now() - make_interval(days => ${ctx.env.EVENT_RETENTION_DAYS})`;
  await ctx.sql`DELETE FROM mplus_runs WHERE completed_at < now() - make_interval(days => ${RUNS_KEPT_DAYS})`;
  // Snapshots nobody opened for two months; they're re-read if someone does.
  const details = await ctx.sql`DELETE FROM character_details WHERE fetched_at < now() - interval '60 days'`;
  await ctx.sql`DELETE FROM character_renders WHERE fetched_at < now() - interval '60 days'`;
  await ctx.sql`DELETE FROM character_requests WHERE requested_at < now() - interval '1 day'`;
  let seasonRows = 0;
  for (const game of ctx.env.GAMES) {
    const { current, past } = await storedSeasons(ctx, game);
    if (current == null) continue;
    const keep = [...past, current];
    const entries = await ctx.sql`DELETE FROM entries WHERE game = ${game} AND season <> ALL(${keep})`;
    await ctx.sql`DELETE FROM boards WHERE game = ${game} AND season <> ALL(${keep})`;
    await ctx.sql`DELETE FROM cutoffs WHERE game = ${game} AND season <> ALL(${keep})`;
    // Departed records only matter while their season is still being played.
    await ctx.sql`DELETE FROM departed_entries WHERE game = ${game} AND season <> ${current}`;
    seasonRows += entries.count;
  }
  return `${events.count} old rating changes, ${details.count} cached profiles, ${seasonRows} rows of dropped seasons`;
}
