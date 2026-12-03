import Link from "next/link";
import { isEmpty, toggleClass, toggleSpec, type Selection } from "@/lib/selection";
import type { ClassRow, SpecRow } from "@/server/queries";
import { cx } from "./ui";

/** Left out of every picker: Guardian would make Druid the only four-spec column. */
export const EXCLUDED_SPECS = new Set(["druid-guardian"]);

/**
 * The class / spec multi-select every leaderboard shares: one column per class (class icon on
 * top, its specs underneath) in the game's class order. Click to add, click again to remove;
 * Reset clears everything. Every icon is a plain link to the resulting selection, so it works
 * without JavaScript and the URL can be shared.
 */
export function SpecPicker({
  classes,
  specs,
  selection,
  hrefFor,
  resetHref,
}: {
  classes: ClassRow[];
  /** The specs that can be picked (already filtered). */
  specs: SpecRow[];
  selection: Selection;
  hrefFor: (next: Selection) => string;
  resetHref: string;
}) {
  const pickable = specs.map((s) => ({ key: s.key, classId: s.classId }));
  const columns = [...classes]
    .sort((a, b) => a.id - b.id)
    .map((cls) => ({ cls, specs: specs.filter((s) => s.classId === cls.id) }))
    .filter((column) => column.specs.length);
  const any = !isEmpty(selection);
  const specOn = (spec: SpecRow) => selection.classIds.includes(spec.classId) || selection.specKeys.includes(spec.key);

  return (
    <div className="card relative p-3 pt-10 sm:p-4 sm:pt-11">
      {/* Only with something picked; it sits in the reserved top padding, so nothing moves. */}
      {any && (
        <Link
          href={resetHref}
          scroll={false}
          className="absolute top-2.5 right-3 inline-flex h-7 items-center rounded-md px-2 text-xs font-medium text-fg-3 hover:bg-hover hover:text-fg sm:top-3 sm:right-4"
        >
          Reset
        </Link>
      )}
      <div className="grid gap-x-1 sm:gap-x-2" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
        {columns.map(({ cls, specs: classSpecs }) => {
          const classOn = selection.classIds.includes(cls.id);
          return (
            <div key={cls.id} className="flex flex-col items-center gap-1.5">
              <Link
                href={hrefFor(toggleClass(selection, cls.id, pickable))}
                aria-label={cls.name}
                aria-pressed={classOn}
                title={cls.name}
                scroll={false}
                className={cx(
                  "block w-full max-w-10 rounded-md border-2 p-px transition-opacity",
                  classOn ? "border-accent" : "border-transparent hover:border-line-strong",
                  any && !classOn && !classSpecs.some(specOn) && "opacity-40 hover:opacity-100",
                )}
              >
                <Icon src={cls.iconUrl} />
              </Link>
              {classSpecs.map((spec) => {
                const on = specOn(spec);
                return (
                  <Link
                    key={spec.id}
                    href={hrefFor(toggleSpec(selection, spec, pickable))}
                    aria-label={`${spec.name} ${cls.name}`}
                    aria-pressed={on}
                    title={`${spec.name} ${cls.name}`}
                    scroll={false}
                    className={cx(
                      "block w-full max-w-8 rounded-md border-2 p-px transition-opacity",
                      on ? (classOn ? "border-accent/50" : "border-accent") : "border-transparent hover:border-line-strong",
                      any && !on && "opacity-40 hover:opacity-100",
                    )}
                  >
                    <Icon src={spec.iconUrl} />
                  </Link>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Icon({ src }: { src: string | null }) {
  return src ? (
    <img src={src} alt="" width={40} height={40} loading="lazy" decoding="async" className="block aspect-square h-auto w-full rounded" />
  ) : (
    <span className="block aspect-square w-full rounded bg-raised" aria-hidden />
  );
}
