import { timeAgo } from "@/lib/format";
import { GAME_LABEL, REGION_LABEL } from "@/lib/wow";
import type { ResolvedScope } from "@/server/scope";

/** "Retail · US · Midnight Season 2 · updated 4 min ago" */
export function ScopeLine({ scope, syncedAt }: { scope: ResolvedScope; syncedAt?: Date | null }) {
  const past = scope.season !== scope.currentSeason;
  return (
    <>
      {GAME_LABEL[scope.game]} · {REGION_LABEL[scope.region]} · {scope.seasonName ?? `Season ${scope.season}`}
      {past ? " (final standings)" : syncedAt !== undefined ? ` · updated ${timeAgo(syncedAt)}` : ""}
    </>
  );
}
