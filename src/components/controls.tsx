"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cx, FactionIcon } from "./ui";
import type { Faction } from "@/lib/wow";

const FACTION_CHOICES: { value: string; label: string; faction: Faction | null }[] = [
  { value: "", label: "All", faction: null },
  { value: "alliance", label: "Alliance", faction: "ALLIANCE" },
  { value: "horde", label: "Horde", faction: "HORDE" },
];

const selectClass =
  "h-9 rounded-lg border border-line bg-surface px-2.5 text-sm text-fg focus:border-line-strong focus:outline-none";

/** Updates some search params in place (no scroll jump), dropping the page numbers. */
function useParamUpdater() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    // A new filter starts every list over: the main page and the side lists' (activity).
    for (const key of ["page", "ap", "cp"]) next.delete(key);
    for (const [key, value] of Object.entries(changes)) {
      if (value == null || value === "") next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  };
  return { update, pending, params };
}

/** Fixed-size "updating" marker so nothing moves while a filter loads. */
function Pending({ active }: { active: boolean }) {
  return (
    <span aria-live="polite" className={cx("inline-flex h-9 w-20 items-center text-xs text-fg-4", !active && "invisible")}>
      Updating…
    </span>
  );
}

export function SeasonSelect({ seasons, value, current }: { seasons: { id: number; name: string | null }[]; value: number; current: number }) {
  const { update, pending } = useParamUpdater();
  if (seasons.length < 2) return null;
  return (
    <label className="flex items-center gap-2 text-sm text-fg-3">
      <span className="sr-only sm:not-sr-only">Season</span>
      <select
        className={cx(selectClass, "w-64 max-w-full", pending && "opacity-70")}
        value={value}
        onChange={(event) => update({ season: Number(event.target.value) === current ? null : event.target.value })}
      >
        {seasons.map((season) => (
          <option key={season.id} value={season.id}>
            {season.name ?? `Season ${season.id}`}
            {season.id === current ? " (current)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Name search and faction; class and spec are picked in the SpecPicker above the table. */
export function StandingsFilters({ initial }: { initial: { faction: string | null; query: string } }) {
  const { update, pending } = useParamUpdater();
  const [query, setQuery] = useState(initial.query);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="filter-name">
        Player or realm
      </label>
      <input
        id="filter-name"
        type="search"
        value={query}
        placeholder="Player or realm"
        maxLength={24}
        autoComplete="off"
        onChange={(event) => {
          const value = event.target.value;
          setQuery(value);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => update({ q: value.trim() || null }), 350);
        }}
        className={cx(selectClass, "w-full min-w-0 placeholder:text-fg-4 sm:w-48")}
      />
      <div role="group" aria-label="Faction" className="inline-flex h-9 rounded-lg border border-line bg-surface p-0.5">
        {FACTION_CHOICES.map((choice) => {
          const active = (initial.faction ?? "") === choice.value;
          return (
            <button
              key={choice.value || "all"}
              type="button"
              aria-pressed={active}
              title={choice.label}
              onClick={() => update({ faction: choice.value || null })}
              className={cx(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
                active ? "bg-raised text-fg" : "text-fg-4 hover:text-fg-2",
              )}
            >
              {choice.faction ? <FactionIcon faction={choice.faction} size={18} /> : null}
              <span className={choice.faction ? "sr-only" : undefined}>{choice.label}</span>
            </button>
          );
        })}
      </div>
      <Pending active={pending} />
    </div>
  );
}

/** Small select that sets one search param (used by statistics and activity). */
export function ParamSelect({
  name,
  label,
  value,
  options,
  defaultValue,
  className,
}: {
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  defaultValue: string;
  className?: string;
}) {
  const { update, pending } = useParamUpdater();
  return (
    <label className="flex items-center gap-2 text-sm text-fg-3">
      <span>{label}</span>
      <select
        className={cx(selectClass, className, pending && "opacity-70")}
        value={value}
        onChange={(event) => update({ [name]: event.target.value === defaultValue ? null : event.target.value })}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
      className="inline-flex h-8 w-20 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-raised text-xs font-medium text-fg hover:bg-hover"
    >
      {copied ? "Copied" : label}
    </button>
  );
}

/**
 * Two-handle rating range from the lowest to the highest rating seen. Each change waits for a
 * short pause before it reaches the URL, so dragging doesn't load the page at every step. The full
 * range means no filter (no params).
 */
export function RatingRange({ bounds, value, step = 50 }: { bounds: [number, number]; value: [number, number]; step?: number }) {
  const { update, pending } = useParamUpdater();
  const [lo, setLo] = useState(value[0]);
  const [hi, setHi] = useState(value[1]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [from, to] = bounds;
  const span = Math.max(1, to - from);
  // A new range from the URL (back button, another link) moves the handles too.
  const [seen, setSeen] = useState(value);
  if (seen[0] !== value[0] || seen[1] !== value[1]) {
    setSeen(value);
    setLo(value[0]);
    setHi(value[1]);
  }
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const commit = (nextLo: number, nextHi: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      update({ min: nextLo > from ? String(nextLo) : null, max: nextHi < to ? String(nextHi) : null });
    }, 350);
  };
  const pct = (v: number) => ((v - from) / span) * 100;
  const label = (v: number) => v.toLocaleString("en-US");

  return (
    <div className={cx("flex h-9 items-center gap-3 text-sm", pending && "opacity-70")}>
      <span className="text-fg-3">Rating</span>
      <span className="tabular w-11 text-right text-fg">{label(lo)}</span>
      <div className="relative h-9 w-40 sm:w-56">
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-line" />
        <span aria-hidden className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-accent" style={{ left: `${pct(lo)}%`, width: `${pct(hi) - pct(lo)}%` }} />
        <input
          type="range"
          aria-label="Lowest rating"
          className="range-dual"
          min={from}
          max={to}
          step={step}
          value={lo}
          onChange={(event) => {
            const next = Math.min(Number(event.target.value), hi - step);
            setLo(next);
            commit(next, hi);
          }}
        />
        <input
          type="range"
          aria-label="Highest rating"
          className="range-dual"
          min={from}
          max={to}
          step={step}
          value={hi}
          onChange={(event) => {
            const next = Math.max(Number(event.target.value), lo + step);
            setHi(next);
            commit(lo, next);
          }}
        />
      </div>
      <span className="tabular w-11 text-fg">{label(hi)}</span>
    </div>
  );
}
