import Link from "next/link";
import { formatInt } from "@/lib/format";
import { SPEC_RANKS, axisTicks, ridgeDomain, ridgePath, type RatingBucket, type SpecRank } from "@/lib/ridgeline";
import { GameIcon, cx } from "./ui";

export type RidgeRow = {
  key: string;
  name: string;
  icon: string | null;
  color: string;
  count: number;
  at: Record<SpecRank, number | null>;
  buckets: RatingBucket[];
  /** The spec's rank-one cutoff on Shuffle/Blitz. */
  cutoff: number | null;
};

/**
 * Rating by spec: one row per spec, the shape of its rating distribution on a shared rating
 * axis, a dot at the rating of its Nth best player, sorted by that rating. Server-rendered
 * HTML and SVG; rows are focusable and show every number on hover or focus.
 */
export function SpecRidgeline({
  rows,
  rank,
  bucket,
  minRating,
  cutoffLabel,
}: {
  rows: RidgeRow[];
  rank: SpecRank;
  bucket: number;
  minRating: number;
  cutoffLabel: string;
}) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-fg-4">No data yet</p>;
  const [lo, hi] = ridgeDomain(rows, rank, minRating);
  const ticks = axisTicks(lo, hi);
  const pos = (rating: number) => ((rating - lo) / (hi - lo)) * 100;
  const inside = (rating: number | null): rating is number => rating != null && rating >= lo && rating <= hi;
  const sorted = [...rows].sort((a, b) => (b.at[rank] ?? -1) - (a.at[rank] ?? -1) || b.count - a.count);
  const hasCutoffs = rows.some((row) => row.cutoff != null);
  // Phones show the spec icon only (the name is in the tooltip) so the plot keeps its width.
  const grid = "grid grid-cols-[1.5rem_1fr_3rem] gap-x-2 sm:grid-cols-[minmax(0,11rem)_1fr_4rem] sm:gap-x-3";

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-fg-3">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full bg-fg ring-2 ring-surface" />#{formatInt(rank)}
        </span>
        {hasCutoffs && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-0.5 rounded-full bg-gold" />
            {cutoffLabel}
          </span>
        )}
      </div>

      <div className={cx(grid, "h-5 items-end text-[11px] text-fg-4")} aria-hidden>
        <span />
        <div className="relative h-full">
          {ticks.map((tick) => (
            <span key={tick} className="tabular absolute bottom-0 -translate-x-1/2 whitespace-nowrap" style={{ left: `${pos(tick)}%` }}>
              {formatInt(tick)}
            </span>
          ))}
        </div>
        <span className="tabular text-right">#{formatInt(rank)}</span>
      </div>

      <ul className="mt-1">
        {sorted.map((row) => {
          const value = row.at[rank];
          const summary = SPEC_RANKS.map((r) => `#${r} ${row.at[r] ?? "none"}`).join(", ");
          return (
            <li
              key={row.key}
              tabIndex={0}
              aria-label={`${row.name}: ${summary}, ${row.count} players${row.cutoff != null ? `, ${cutoffLabel} ${row.cutoff}` : ""}`}
              className={cx(grid, "group relative h-8 items-center rounded-md outline-none hover:bg-raised/40 focus-visible:bg-raised/60")}
            >
              <span className="flex min-w-0 items-center gap-2 text-sm sm:pl-1">
                <GameIcon src={row.icon} alt="" size={18} />
                <span className="truncate max-sm:sr-only" style={{ color: row.color }}>
                  {row.name}
                </span>
              </span>

              <div className="relative h-full">
                {ticks.map((tick) => (
                  <span key={tick} aria-hidden className="absolute inset-y-0 w-px bg-line/50" style={{ left: `${pos(tick)}%` }} />
                ))}
                <svg aria-hidden viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                  <path d={ridgePath(row.buckets, bucket, lo, hi)} fill={row.color} fillOpacity={0.22} stroke={row.color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                </svg>
                {inside(row.cutoff) && (
                  <span aria-hidden className="absolute inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-gold" style={{ left: `${pos(row.cutoff)}%` }} />
                )}
                {inside(value) ? (
                  <span
                    aria-hidden
                    className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg ring-2 ring-surface"
                    style={{ left: `${pos(value)}%` }}
                  />
                ) : (
                  value != null && (
                    <span aria-hidden className={cx("absolute top-1/2 -translate-y-1/2 text-[9px] leading-none text-fg-3", value < lo ? "left-0.5" : "right-0.5")}>
                      {value < lo ? "◀" : "▶"}
                    </span>
                  )
                )}
              </div>

              <span className="tabular pr-1 text-right text-sm text-fg">{formatInt(value)}</span>

              <span
                role="tooltip"
                className="pointer-events-none absolute right-0 bottom-full z-30 mb-1 hidden w-48 rounded-lg border border-line-strong bg-bg p-3 text-xs shadow-xl shadow-black/50 group-hover:block group-focus-visible:block"
              >
                <span className="mb-1.5 block font-semibold" style={{ color: row.color }}>
                  {row.name}
                </span>
                {SPEC_RANKS.map((r) => (
                  <span key={r} className={cx("flex justify-between", r === rank ? "text-fg" : "text-fg-3")}>
                    <span>#{formatInt(r)}</span>
                    <span className="tabular">{formatInt(row.at[r])}</span>
                  </span>
                ))}
                {row.cutoff != null && (
                  <span className="flex justify-between text-gold">
                    <span>{cutoffLabel}</span>
                    <span className="tabular">{formatInt(row.cutoff)}</span>
                  </span>
                )}
                <span className="mt-1 flex justify-between border-t border-line pt-1 text-fg-3">
                  <span>Players</span>
                  <span className="tabular">{formatInt(row.count)}</span>
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Links choosing which rank the rows compare and sort by. */
export function RankSwitch({ rank, hrefFor }: { rank: SpecRank; hrefFor: (rank: SpecRank) => string }) {
  return (
    <nav aria-label="Compare at" className="inline-flex h-8 rounded-lg border border-line bg-surface p-0.5">
      {SPEC_RANKS.map((r) => (
        <Link
          key={r}
          href={hrefFor(r)}
          scroll={false}
          aria-current={r === rank ? "true" : undefined}
          className={cx(
            "tabular inline-flex items-center rounded-md px-2.5 text-xs font-semibold transition-colors",
            r === rank ? "bg-raised text-fg" : "text-fg-4 hover:text-fg-2",
          )}
        >
          #{formatInt(r)}
        </Link>
      ))}
    </nav>
  );
}
