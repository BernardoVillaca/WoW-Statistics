import type { ReactNode } from "react";
import { formatDate, formatInt, percent } from "@/lib/format";
import { cx } from "./ui";

export type BarItem = { key: string; label: ReactNode; value: number; color?: string; note?: ReactNode };

/** Horizontal bars, longest first. Pure HTML/CSS, rendered on the server. */
export function BarList({ items, total, emptyText = "No data yet" }: { items: BarItem[]; total?: number; emptyText?: string }) {
  if (!items.length) return <p className="px-4 py-8 text-center text-sm text-fg-4">{emptyText}</p>;
  const max = Math.max(...items.map((item) => item.value), 1);
  const sum = total ?? items.reduce((acc, item) => acc + item.value, 0);
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((item) => (
        <li key={item.key} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 text-sm max-sm:grid-cols-[minmax(0,8.5rem)_1fr_auto]">
          <div className="min-w-0 truncate">{item.label}</div>
          <div className="h-2.5 overflow-hidden rounded-full bg-raised">
            <div className="h-full rounded-full" style={{ width: `${(item.value / max) * 100}%`, background: item.color ?? "var(--color-accent)" }} />
          </div>
          <div className="tabular w-24 text-right text-xs text-fg-3">
            {formatInt(item.value)} <span className="text-fg-4">· {percent(item.value, sum)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Vertical bars with labels underneath (rating buckets, hours of the day). */
export function Columns({
  items,
  height = 140,
  labelEvery = 1,
  valueLabel = "players",
  markers,
}: {
  items: { key: string; label: string; value: number; hint?: string }[];
  height?: number;
  labelEvery?: number;
  valueLabel?: string;
  /** Vertical marks over the columns (reward cutoffs), `at` from 0 (left edge) to 1 (right edge). */
  markers?: { at: number; label: string }[];
}) {
  const max = Math.max(...items.map((item) => item.value), 1);
  // Lines on the plot, named in a legend under the axis (left to right, so they read in order).
  const placed = [...(markers ?? [])].sort((a, b) => a.at - b.at);
  return (
    <div>
      <div className="relative flex items-end gap-[3px]" style={{ height }}>
        {items.map((item) => (
          <div
            key={item.key}
            className="group relative flex h-full flex-1 items-end"
            title={`${item.label}: ${formatInt(item.value)} ${valueLabel}${item.hint ? ` · ${item.hint}` : ""}`}
          >
            <div className="w-full rounded-t-[3px] bg-accent/75 group-hover:bg-accent" style={{ height: `${Math.max(item.value ? 2 : 0, (item.value / max) * 100)}%` }} />
          </div>
        ))}
        {placed.map((marker) => (
          <span
            key={`${marker.label}-${marker.at}`}
            title={marker.label}
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-gold/80"
            style={{ left: `${marker.at * 100}%` }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex gap-[3px]">
        {items.map((item, i) => (
          <div key={item.key} className="tabular flex-1 overflow-visible text-center text-[10px] whitespace-nowrap text-fg-4">
            {i % labelEvery === 0 ? item.label : ""}
          </div>
        ))}
      </div>
      {placed.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-3">
          {placed.map((marker) => (
            <li key={`${marker.label}-${marker.at}`} className="tabular inline-flex items-center gap-1.5 whitespace-nowrap">
              <span aria-hidden className="h-3 w-0.5 rounded-full bg-gold" />
              {marker.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Rounded axis steps (1, 2, 2.5, 5 × 10ⁿ) from 0 to at least `max`, about `count` of them. */
export function niceTicks(max: number, count = 4): number[] {
  const raw = Math.max(max, 1) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const top = Math.ceil(Math.max(max, 1) / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step));
}

export type LinePoint = { key: string; label: string; value: number; hint: string; partial?: boolean };

/**
 * One series over equal slots: values on a y axis from 0, a point per slot, a guide line and a
 * tooltip on hover or focus. A partial (still running) last slot is drawn dashed with a hollow
 * point. The line is SVG stretched to the box; labels, points and tooltips are HTML so they keep
 * their size at any width.
 */
export function SlotLine({ points, valueLabel, height = 180 }: { points: LinePoint[]; valueLabel: string; height?: number }) {
  const ticks = niceTicks(Math.max(...points.map((p) => p.value), 0));
  const top = ticks[ticks.length - 1]!;
  const n = points.length;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (v: number) => (1 - v / top) * 100;
  const line = (list: { i: number; v: number }[]) => list.map(({ i, v }) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const done = points.map((p, i) => ({ i, v: p.value, partial: p.partial })).filter((p) => !p.partial);
  const last = points.length - 1;
  const tail = points[last]?.partial && last > 0 ? [{ i: last - 1, v: points[last - 1]!.value }, { i: last, v: points[last]!.value }] : null;

  return (
    <div className="flex gap-2">
      <div aria-hidden className="relative w-10 shrink-0" style={{ height }}>
        {ticks.map((t) => (
          <span key={t} className="tabular absolute right-0 -translate-y-1/2 text-[11px] text-fg-4" style={{ top: `${y(t)}%` }}>
            {formatInt(t)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative" style={{ height }}>
          {ticks.map((t) => (
            <span key={t} aria-hidden className={cx("absolute inset-x-0 border-t", t === 0 ? "border-line-strong" : "border-line/70 border-dashed")} style={{ top: `${y(t)}%` }} />
          ))}
          <svg aria-hidden className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
            {done.length > 1 && (
              <polyline points={line(done)} fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            )}
            {tail && (
              <polyline points={line(tail)} fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeDasharray="4 4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            )}
          </svg>
          {points.map((p, i) => {
            const high = y(p.value) < 35;
            return (
              <div
                key={p.key}
                data-slot
                tabIndex={0}
                aria-label={`${p.label}: ${formatInt(p.value)} ${valueLabel} · ${p.hint}`}
                className="group absolute inset-y-0 -translate-x-1/2 outline-none hover:z-20 focus-visible:z-20"
                style={{ left: `${x(i)}%`, width: `${100 / n}%` }}
              >
                <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-line-strong opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
                <span
                  aria-hidden
                  className={cx(
                    "absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent ring-2 ring-surface",
                    p.partial ? "bg-surface" : "bg-accent",
                  )}
                  style={{ top: `${y(p.value)}%` }}
                />
                <span
                  role="tooltip"
                  className={cx(
                    "pointer-events-none absolute z-10 rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-xs whitespace-nowrap text-fg-2 opacity-0 shadow-lg group-hover:opacity-100 group-focus-visible:opacity-100",
                    i === 0 ? "left-1/2" : i === last ? "right-1/2" : "left-1/2 -translate-x-1/2",
                  )}
                  style={high ? { top: `calc(${y(p.value)}% + 12px)` } : { bottom: `calc(${100 - y(p.value)}% + 12px)` }}
                >
                  <span className="tabular block font-semibold text-fg">
                    {formatInt(p.value)} {valueLabel}
                  </span>
                  {p.hint}
                </span>
              </div>
            );
          })}
        </div>
        <div aria-hidden className="mt-2 flex">
          {points.map((p) => (
            <span key={p.key} className="tabular flex-1 text-center text-[11px] whitespace-nowrap text-fg-4">
              {p.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export type Series = { key: string; label: string; color: string; points: { at: Date; rating: number }[] };

/** Rating over time, one line per board. SVG scaled to its container; fixed height. */
export function RatingChart({ series, height = 200 }: { series: Series[]; height?: number }) {
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return <p className="flex items-center justify-center text-sm text-fg-4" style={{ height }}>Not enough games tracked yet for a chart.</p>;
  const width = 720;
  const pad = { top: 12, right: 12, bottom: 24, left: 44 };
  const times = all.map((p) => p.at.getTime());
  const ratings = all.map((p) => p.rating);
  const t0 = Math.min(...times);
  const t1 = Math.max(...times);
  const r0 = Math.floor((Math.min(...ratings) - 25) / 50) * 50;
  const r1 = Math.ceil((Math.max(...ratings) + 25) / 50) * 50;
  const x = (t: number) => pad.left + ((t - t0) / Math.max(1, t1 - t0)) * (width - pad.left - pad.right);
  const y = (r: number) => pad.top + (1 - (r - r0) / Math.max(1, r1 - r0)) * (height - pad.top - pad.bottom);
  const ticks = [r0, Math.round((r0 + r1) / 2 / 50) * 50, r1];
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full" style={{ maxHeight: height }} role="img" aria-label="Rating over time">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" strokeDasharray="3 4" />
            <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="var(--color-fg-4)">
              {tick}
            </text>
          </g>
        ))}
        <text x={pad.left} y={height - 6} fontSize="11" fill="var(--color-fg-4)">
          {formatDate(new Date(t0))}
        </text>
        <text x={width - pad.right} y={height - 6} textAnchor="end" fontSize="11" fill="var(--color-fg-4)">
          {formatDate(new Date(t1))}
        </text>
        {series.map((s) =>
          s.points.length > 1 ? (
            <polyline
              key={s.key}
              fill="none"
              stroke={s.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={s.points.map((p) => `${x(p.at.getTime()).toFixed(1)},${y(p.rating).toFixed(1)}`).join(" ")}
            />
          ) : (
            <g key={s.key}>
              {s.points.map((p) => (
                <circle key={p.at.getTime()} cx={x(p.at.getTime())} cy={y(p.rating)} r="3" fill={s.color} />
              ))}
            </g>
          ),
        )}
      </svg>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5 text-xs text-fg-3">
            <span className={cx("inline-block h-0.5 w-4 rounded")} style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
