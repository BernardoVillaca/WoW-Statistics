import Link from "next/link";
import type { ReactNode } from "react";
import type { PvpTalentRef, SpecLoadout, TreeLayout } from "@/lib/armory";
import { CopyButton } from "@/components/controls";
import { cx, GameIcon } from "@/components/ui";
import { pointsIn, TalentTree } from "./TalentTree";

/**
 * The talents of one spec: spec tabs (every spec the character has set up), the class, hero and
 * spec trees side by side like the in-game window, PvP talents and the import code.
 */
export function Talents({
  loadouts,
  current,
  layout,
  className,
  hrefFor,
}: {
  loadouts: SpecLoadout[];
  current: SpecLoadout;
  layout: TreeLayout | null;
  className: string | null;
  hrefFor: (specId: number) => string;
}) {
  const hero = layout?.heroTrees.find((tree) => tree.id === current.heroTreeId) ?? null;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {loadouts.length > 1 ? (
          <nav aria-label="Specs" className="flex flex-wrap gap-1">
            {loadouts.map((loadout) => (
              <Link
                key={loadout.specId}
                href={hrefFor(loadout.specId)}
                scroll={false}
                aria-current={loadout.specId === current.specId ? "page" : undefined}
                className={cx(
                  "inline-flex h-8 items-center rounded-lg border px-3 text-sm font-medium",
                  loadout.specId === current.specId ? "border-line-strong bg-raised text-fg" : "border-transparent text-fg-3 hover:bg-hover hover:text-fg",
                )}
              >
                {loadout.specName}
                {loadout.active && <span className="ml-1.5 text-xs font-normal text-fg-4">active</span>}
              </Link>
            ))}
          </nav>
        ) : (
          <span />
        )}
        {current.code && (
          <div className="flex min-w-0 items-center gap-2">
            <code className="hidden max-w-[16rem] truncate text-xs text-fg-4 sm:block">{current.code}</code>
            <CopyButton text={current.code} label="Copy build" />
          </div>
        )}
      </div>

      {layout ? (
        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,1fr)]">
          <TreePanel title={className ?? "Class"} points={pointsIn(layout.classNodes, current.selected)}>
            <TalentTree nodes={layout.classNodes} selected={current.selected} label={`${className ?? "Class"} talents`} />
          </TreePanel>
          <TreePanel title={hero?.name ?? current.heroTreeName ?? "Hero talents"} points={hero ? pointsIn(hero.nodes, current.selected) : 0} narrow>
            {hero ? (
              <TalentTree nodes={hero.nodes} selected={current.selected} label={`${hero.name} talents`} />
            ) : (
              <p className="py-6 text-center text-xs text-fg-4">No hero talents picked.</p>
            )}
          </TreePanel>
          <TreePanel title={current.specName} points={pointsIn(layout.specNodes, current.selected)}>
            <TalentTree nodes={layout.specNodes} selected={current.selected} label={`${current.specName} talents`} />
          </TreePanel>
        </div>
      ) : current.talents.length ? (
        <div className="mt-4">
          <TalentList title="Talents" talents={current.talents} />
        </div>
      ) : (
        <p className="mt-4 rounded-lg border border-line bg-raised/40 px-4 py-6 text-center text-sm text-fg-4">
          The talent tree for this spec is still being loaded. The build code above already works in game.
        </p>
      )}

      {current.pvpTalents.length > 0 && (
        <div className="mt-4">
          <TalentList title="PvP talents" talents={current.pvpTalents} />
        </div>
      )}
    </div>
  );
}

function TreePanel({ title, points, narrow, children }: { title: string; points: number; narrow?: boolean; children: ReactNode }) {
  return (
    <section className={cx("flex flex-col rounded-xl border border-line bg-bg/60 p-3 sm:p-4", narrow && "mx-auto w-full max-w-[16rem] xl:max-w-none")}>
      <header className="mb-3 flex items-start justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase leading-4 tracking-wider text-fg-2">{title}</h3>
        <span className="tabular shrink-0 rounded-md border border-line px-1.5 text-xs text-gold">{points}</span>
      </header>
      {/* The small hero tree sits in the middle of its (taller) column. */}
      <div className={cx(narrow && "flex flex-1 items-center")}>
        <div className="w-full">{children}</div>
      </div>
    </section>
  );
}

function TalentList({ title, talents }: { title: string; talents: PvpTalentRef[] }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-fg-2">{title}</h3>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {talents.map((talent) => (
          <li key={talent.name} className="group relative flex items-center gap-3 rounded-lg border border-line bg-raised/40 px-3 py-2">
            <GameIcon src={talent.icon} alt="" size={32} className="rounded-md" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-fg">{talent.name}</span>
              {talent.description && <span className="block truncate text-xs text-fg-4">{talent.description}</span>}
            </span>
            {talent.description && (
              <span
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 hidden w-72 max-w-[80vw] rounded-lg border border-line-strong bg-bg p-3 text-xs leading-5 text-fg-3 shadow-xl shadow-black/50 group-hover:block"
              >
                {talent.description}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
