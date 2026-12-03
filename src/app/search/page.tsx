import type { Metadata } from "next";
import { PlayerName } from "@/components/PlayerName";
import { Card, CardHeader, EmptyState, PageHeader, Pill } from "@/components/ui";
import { formatInt } from "@/lib/format";
import { param } from "@/lib/urls";
import { BRACKET_SHORT, GAME_LABEL, REGION_LABEL, parseBoardName } from "@/lib/wow";
import { searchCharacters } from "@/server/queries";
import type { SearchParams } from "@/server/scope";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Search players", robots: { index: false } };

export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = (param((await searchParams).q) ?? "").trim().slice(0, 24);
  const results = query.length >= 2 ? await searchCharacters(query) : [];

  return (
    <main className="container-page">
      <PageHeader title="Search players" />
      <form action="/search" method="get" role="search" className="mb-4 flex gap-2">
        <label htmlFor="search-page-q" className="sr-only">
          Character name
        </label>
        <input
          id="search-page-q"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Character name"
          minLength={2}
          maxLength={24}
          autoComplete="off"
          className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm text-fg placeholder:text-fg-4 focus:border-line-strong focus:outline-none sm:max-w-sm"
        />
        <button type="submit" className="h-10 rounded-lg bg-accent-strong px-4 text-sm font-medium text-white hover:bg-accent">
          Search
        </button>
      </form>
      <Card>
        <CardHeader title={query.length >= 2 ? `${results.length === 50 ? "50+" : results.length} results for “${query}”` : "Type at least two letters"} />
        {query.length >= 2 && !results.length ? (
          <EmptyState title="No players found">Only characters that appear on a leaderboard are listed.</EmptyState>
        ) : (
          <ul className="divide-y divide-line/70">
            {results.map((row) => {
              const bracket = row.bestBoard ? parseBoardName(row.bestBoard)?.bracket : null;
              return (
                <li key={`${row.game}-${row.region}-${row.characterId}`} className="flex h-14 items-center gap-3 px-4 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <PlayerName player={row} game={row.game} region={row.region} />
                  </div>
                  <Pill>
                    {GAME_LABEL[row.game]} · {REGION_LABEL[row.region]}
                  </Pill>
                  <span className="tabular hidden w-28 text-right text-xs text-fg-4 sm:block">
                    {row.best != null && bracket ? `${BRACKET_SHORT[bracket]} ${formatInt(row.best)}` : "not ranked now"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </main>
  );
}
