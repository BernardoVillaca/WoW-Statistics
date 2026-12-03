import Link from "next/link";
import { formatInt, timeAgo, winRate } from "@/lib/format";
import type { Game, Region } from "@/lib/wow";
import type { StandingRow } from "@/server/queries";
import { PlayerName } from "./PlayerName";
import { cx, EmptyState, FactionMark } from "./ui";

/**
 * A page of a leaderboard. Rows are a fixed height so paging and filtering never shift layout.
 * Ranks of players at or above the bracket's top-title cutoff (`titled`) are gold.
 */
export function StandingsTable({
  rows,
  game,
  region,
  titleLabel = null,
  emptyTitle = "No players match",
  emptyHint,
}: {
  rows: (StandingRow & { titled?: boolean })[];
  game: Game;
  region: Region;
  /** "Rank 1" (Retail) or the Classic title the gold ranks are on track for. */
  titleLabel?: string | null;
  emptyTitle?: string;
  emptyHint?: string;
}) {
  if (!rows.length) return <EmptyState title={emptyTitle}>{emptyHint}</EmptyState>;
  // Fixed layout: the player column takes a set share and the numbers split the rest evenly,
  // centred, so they don't drift to the far edge on wide screens.
  const num = "py-2.5 text-center font-medium";
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[20rem] table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium uppercase tracking-wider text-fg-4">
            <th scope="col" className="w-11 py-2.5 pl-4 pr-2 font-medium sm:w-16 sm:pl-5">
              #
            </th>
            <th scope="col" className="py-2.5 pr-3 font-medium sm:w-[34%]">
              Player
            </th>
            <th scope="col" className="w-8 py-2.5 pr-3 font-medium sm:w-10">
              <span className="sr-only">Faction</span>
            </th>
            <th scope="col" className={cx(num, "w-20 pr-4 sm:w-auto sm:pr-0")}>
              Rating
            </th>
            <th scope="col" className={cx(num, "hidden sm:table-cell")}>
              W–L
            </th>
            <th scope="col" className={cx(num, "hidden sm:table-cell")}>
              Win %
            </th>
            <th scope="col" className={cx(num, "hidden pr-4 sm:table-cell sm:pr-5")}>
              Last played
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.characterId}-${row.board}`} className="h-14 border-b border-line/70 last:border-0 hover:bg-hover/50">
              <td
                className={cx("tabular py-2 pl-4 pr-2 font-medium sm:pl-5", row.titled ? "text-gold" : "text-fg-3")}
                title={row.titled && titleLabel ? titleLabel : undefined}
              >
                {row.rank}
              </td>
              <td className="py-2 pr-3">
                <PlayerName player={row} game={game} region={region} />
              </td>
              <td className="py-2 pr-3">
                <FactionMark faction={row.faction} />
              </td>
              <td className="tabular py-2 pr-4 text-center font-semibold text-fg sm:pr-0">{formatInt(row.rating)}</td>
              <td className="tabular hidden py-2 text-center text-fg-3 sm:table-cell">
                {formatInt(row.won)}–{formatInt(row.lost)}
              </td>
              <td className="tabular hidden py-2 text-center text-fg-3 sm:table-cell">{winRate(row.won, row.lost)}</td>
              <td className="hidden py-2 pr-4 text-center text-xs whitespace-nowrap text-fg-4 sm:table-cell sm:pr-5">
                {row.lastPlayed ? timeAgo(row.lastPlayed) : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Previous / next with the page window around the current one. */
export function Pagination({ page, pages, hrefFor }: { page: number; pages: number; hrefFor: (page: number) => string }) {
  if (pages <= 1) return null;
  const windowPages: number[] = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p++) windowPages.push(p);
  const item = "inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2.5 text-sm tabular";
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-5">
      <p className="text-xs text-fg-4">
        Page {page} of {formatInt(pages)}
      </p>
      <ul className="flex items-center gap-1">
        <li>
          {page > 1 ? (
            <Link className={cx(item, "border-line text-fg-2 hover:bg-hover")} href={hrefFor(page - 1)} rel="prev" scroll={false}>
              Prev
            </Link>
          ) : (
            <span className={cx(item, "border-line text-fg-4 opacity-50")}>Prev</span>
          )}
        </li>
        {windowPages.map((p) => (
          <li key={p} className="hidden sm:block">
            <Link
              href={hrefFor(p)}
              aria-current={p === page ? "page" : undefined}
              scroll={false}
              className={cx(item, p === page ? "border-line-strong bg-raised text-fg" : "border-transparent text-fg-3 hover:bg-hover")}
            >
              {p}
            </Link>
          </li>
        ))}
        <li>
          {page < pages ? (
            <Link className={cx(item, "border-line text-fg-2 hover:bg-hover")} href={hrefFor(page + 1)} rel="next" scroll={false}>
              Next
            </Link>
          ) : (
            <span className={cx(item, "border-line text-fg-4 opacity-50")}>Next</span>
          )}
        </li>
      </ul>
    </nav>
  );
}
