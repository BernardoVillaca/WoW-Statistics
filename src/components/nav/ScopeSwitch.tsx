"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cx } from "@/components/ui";
import { GAME_LABEL, GAMES, REGION_LABEL, REGIONS, isGame, isRegion, type Game, type Region } from "@/lib/wow";

/** Pages that are about one character or not about a scope at all. */
const HIDDEN_ON = ["/character", "/search", "/about"];

/**
 * Retail/Classic and US/EU switches. Changing the game drops everything game-specific (season,
 * spec, class, page); changing the region keeps the filters but goes back to page one.
 */
export function ScopeSwitch() {
  const pathname = usePathname();
  const params = useSearchParams();
  if (HIDDEN_ON.some((prefix) => pathname.startsWith(prefix))) return <ScopeSwitchSpacer />;
  const game: Game = isGame(params.get("game")) ? (params.get("game") as Game) : "retail";
  const region: Region = isRegion(params.get("region")) ? (params.get("region") as Region) : "us";

  const hrefFor = (change: { game?: Game; region?: Region }) => {
    const next = change.game ? new URLSearchParams() : new URLSearchParams(params.toString());
    if (change.game) {
      if (region !== "us") next.set("region", region);
      if (change.game !== "retail") next.set("game", change.game);
    }
    if (change.region) {
      next.delete("page");
      if (change.region === "us") next.delete("region");
      else next.set("region", change.region);
    }
    const query = next.toString();
    return query ? `${pathname}?${query}` : pathname;
  };

  return (
    <div className="flex items-center gap-1.5">
      <Segmented
        label="Game version"
        items={GAMES.map((value) => ({ value, label: GAME_LABEL[value], href: hrefFor({ game: value }) }))}
        active={game}
      />
      <Segmented
        label="Region"
        items={REGIONS.map((value) => ({ value, label: REGION_LABEL[value], href: hrefFor({ region: value }) }))}
        active={region}
      />
    </div>
  );
}

/** Keeps the header the same width while the switch is hidden or loading. */
export function ScopeSwitchSpacer() {
  return (
    <div className="flex items-center gap-1.5" aria-hidden>
      <span className="invisible inline-flex h-8 rounded-lg border border-line p-0.5">
        <span className="px-2.5 text-xs leading-7">Retail</span>
        <span className="px-2.5 text-xs leading-7">Classic</span>
      </span>
      <span className="invisible inline-flex h-8 rounded-lg border border-line p-0.5">
        <span className="px-2.5 text-xs leading-7">US</span>
        <span className="px-2.5 text-xs leading-7">EU</span>
      </span>
    </div>
  );
}

function Segmented<T extends string>({ label, items, active }: { label: string; items: { value: T; label: string; href: string }[]; active: T }) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-8 rounded-lg border border-line bg-surface p-0.5">
      {items.map((item) => (
        <Link
          key={item.value}
          href={item.href}
          aria-current={item.value === active ? "true" : undefined}
          className={cx(
            "inline-flex items-center rounded-md px-2.5 text-xs font-semibold transition-colors",
            item.value === active ? "bg-raised text-fg" : "text-fg-4 hover:text-fg-2",
          )}
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}
