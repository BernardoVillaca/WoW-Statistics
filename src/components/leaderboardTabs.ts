import { withScope } from "@/lib/urls";
import { BRACKET_SHORT, LEADERBOARD_ORDER, boardName, type Bracket } from "@/lib/wow";
import { getBoards, getMythicSeason } from "@/server/queries";
import type { ResolvedScope } from "@/server/scope";

export type LeaderboardTab = { href: string; label: string; active: boolean; count: number | null };

/**
 * The tab row every leaderboard shares: 3v3, Shuffle, 2v2, Blitz, RBG (the brackets with players
 * this season), then Mythic+ on Retail.
 */
export async function leaderboardTabs(scope: ResolvedScope, active: Bracket | "mplus"): Promise<LeaderboardTab[]> {
  const [boards, mythic] = await Promise.all([
    getBoards(scope.game, scope.region, scope.season),
    scope.game === "retail" ? getMythicSeason(scope.region) : Promise.resolve(null),
  ]);
  const tabs: LeaderboardTab[] = LEADERBOARD_ORDER.filter((b) => boards.some((row) => row.bracket === b && row.entryCount > 0)).map((b) => ({
    href: withScope(`/leaderboards/${b}`, scope),
    label: BRACKET_SHORT[b],
    active: b === active,
    count: boards.find((row) => row.board === boardName(b))?.entryCount ?? null,
  }));
  if (mythic && mythic.rated > 0) {
    // Mythic+ only has a current season: the link drops a past PvP season.
    tabs.push({ href: withScope("/leaderboards/mplus", { ...scope, season: scope.currentSeason }), label: "M+", active: active === "mplus", count: mythic.rated });
  }
  return tabs;
}
