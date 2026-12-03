import Link from "next/link";
import { NoData } from "@/components/NoData";
import { PlayerName } from "@/components/PlayerName";
import { ScopeLine } from "@/components/ScopeLine";
import { Card, CardHeader, FactionMark, PageHeader, StatTile } from "@/components/ui";
import { formatInt } from "@/lib/format";
import { withScope } from "@/lib/urls";
import { BRACKET_LABEL, parseBoardName, type Bracket } from "@/lib/wow";
import { getActivitySummary, getBoards, getCutoffs, getStandings, getTracked, lastSynced } from "@/server/queries";
import { resolveScope, type SearchParams } from "@/server/scope";

export const dynamic = "force-dynamic";

const FEATURED = ["3v3", "shuffle-overall", "2v2", "blitz-overall", "rbg", "5v5"];

function boardHref(board: string): string {
  const parsed = parseBoardName(board);
  if (!parsed) return "/leaderboards";
  return `/leaderboards/${parsed.bracket}`;
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const scope = await resolveScope(await searchParams);
  if (!scope) return <NoData />;

  const boards = await getBoards(scope.game, scope.region, scope.season);
  const featured = FEATURED.filter((name) => boards.some((b) => b.board === name && b.entryCount > 0));
  const [tops, synced, tracked, cutoffs, activity] = await Promise.all([
    Promise.all(featured.map((board) => getStandings(scope, [board], {}, 1, 10))),
    lastSynced(scope.game, scope.region, scope.season),
    getTracked(scope),
    getCutoffs(scope),
    getActivitySummary(scope, 24),
  ]);
  const games24h = activity.reduce((sum, row) => sum + row.games, 0);
  const titleCutoffs = cutoffs.filter((cutoff) => cutoff.specId == null);
  const specCutoffs = cutoffs.filter((cutoff) => cutoff.specId != null);

  return (
    <main className="container-page">
      <PageHeader
        eyebrow={<ScopeLine scope={scope} syncedAt={synced} />}
        title="World of Warcraft PvP leaderboards"
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Players ranked" value={formatInt(tracked.players)} hint={`on ${formatInt(tracked.boards)} leaderboards`} />
        <StatTile label="Games · 24 h" value={formatInt(games24h)} />
        <StatTile
          label="Top 3v3"
          value={formatInt(tops[featured.indexOf("3v3")]?.rows[0]?.rating ?? null)}
          hint={tops[featured.indexOf("3v3")]?.rows[0]?.name ?? "–"}
        />
        <StatTile
          label={scope.game === "retail" ? "Top Solo Shuffle" : "Top 2v2"}
          value={formatInt(tops[featured.indexOf(scope.game === "retail" ? "shuffle-overall" : "2v2")]?.rows[0]?.rating ?? null)}
          hint={tops[featured.indexOf(scope.game === "retail" ? "shuffle-overall" : "2v2")]?.rows[0]?.name ?? "–"}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {featured.map((board, i) => {
          const bracket = parseBoardName(board)?.bracket as Bracket;
          const rows = tops[i]?.rows ?? [];
          return (
            <Card key={board}>
              <CardHeader
                title={BRACKET_LABEL[bracket]}
                description={`${formatInt(boards.find((b) => b.board === board)?.entryCount ?? 0)} players ranked`}
                action={
                  <Link href={withScope(boardHref(board), scope)} className="text-sm font-medium text-accent hover:underline">
                    Full leaderboard
                  </Link>
                }
              />
              <ol className="divide-y divide-line/70">
                {rows.map((row) => (
                  <li key={row.characterId} className="flex h-12 items-center gap-3 px-4 sm:px-5">
                    <span className="tabular w-6 shrink-0 text-sm font-medium text-fg-3">{row.rank}</span>
                    <div className="min-w-0 flex-1">
                      <PlayerName player={row} game={scope.game} region={scope.region} showRealm={false} />
                    </div>
                    <span className="hidden text-xs text-fg-4 sm:block">{row.realmName ?? row.realmSlug}</span>
                    <span className="tabular w-14 shrink-0 text-right text-sm font-semibold">{formatInt(row.rating)}</span>
                  </li>
                ))}
              </ol>
            </Card>
          );
        })}

        {cutoffs.length > 0 && (
          <Card>
            <CardHeader
              title="Title cutoffs"
              action={
                <Link href={withScope("/cutoffs", scope)} className="text-sm font-medium text-accent hover:underline">
                  All cutoffs
                </Link>
              }
            />
            <div className="px-4 py-2 sm:px-5">
              {titleCutoffs.slice(0, 8).map((cutoff) => (
                <div key={`${cutoff.bracket}-${cutoff.title}-${cutoff.faction}`} className="flex h-11 items-center justify-between gap-3 border-b border-line/60 text-sm">
                  <span className="min-w-0 truncate text-fg-2">{cutoff.title}</span>
                  <span className="flex shrink-0 items-center gap-3">
                    <FactionMark faction={cutoff.faction} />
                    <span className="tabular w-12 text-right font-semibold">{formatInt(cutoff.rating)}</span>
                  </span>
                </div>
              ))}
              {specCutoffs.length > 0 && (
                <div className="flex h-11 items-center justify-between gap-3 border-b border-line/60 text-sm">
                  <span className="min-w-0 truncate text-fg-2">Per-spec titles (Shuffle, Blitz)</span>
                  <span className="tabular shrink-0 font-semibold">
                    {formatInt(Math.min(...specCutoffs.map((c) => c.rating)))}–{formatInt(Math.max(...specCutoffs.map((c) => c.rating)))}
                  </span>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </main>
  );
}
