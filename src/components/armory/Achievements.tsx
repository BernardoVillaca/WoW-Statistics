import { formatDate } from "@/lib/format";
import { expansionOf, isTrackedTitle, TRACKED_TITLES, type PvpAchievements } from "@/lib/pvp";
import { cx } from "@/components/ui";

/**
 * The four titles the site tracks (rank one and Gladiator in 3v3, rank one and Legend in Solo
 * Shuffle): how many seasons each, then every one of those titles grouped by expansion, newest
 * first, newest expansion open. Icons and descriptions come from the stored snapshot; filtering
 * here too keeps snapshots stored before the list was narrowed showing the same thing.
 */
export function Achievements({ achievements }: { achievements: PvpAchievements }) {
  const order: string[] = TRACKED_TITLES.map((title) => title.key);
  const highlights = achievements.highlights.filter((h) => order.includes(h.key)).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const titles = achievements.seasonal.filter((title) => isTrackedTitle(title.name)).sort((a, b) => b.completedAt - a.completedAt);

  const groups = new Map<string, typeof titles>();
  for (const title of titles) {
    const name = expansionOf(title.name);
    groups.set(name, [...(groups.get(name) ?? []), title]);
  }
  // Newest title first, so the groups come out newest expansion first.
  const sections = [...groups.entries()].sort(([a], [b]) => (a === "Other titles" ? 1 : b === "Other titles" ? -1 : 0));

  return (
    <div>
      {highlights.length > 0 ? (
        <ul className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          {highlights.map((h) => (
            <li key={h.key} className="flex min-h-14 items-center gap-3">
              <span className="relative shrink-0">
                <Icon src={h.icon} size={48} />
                <span className="tabular absolute -right-2 -bottom-2 flex size-6 items-center justify-center rounded-full border border-bg bg-gold text-[11px] font-bold text-bg">
                  {h.count}
                </span>
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-fg">{h.label}</span>
                {h.text && <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-fg-3">{h.text}</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-4 text-sm text-fg-4">No rank one, Gladiator or Legend titles yet.</p>
      )}

      {sections.length > 0 && (
        <div className="mt-5 space-y-2">
          {sections.map(([name, list], i) => (
            <details key={name} open={i === 0} className="group rounded-lg border border-line bg-raised/30">
              <summary className="flex h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
                <span>{name}</span>
                <span className="flex items-center gap-3 text-xs font-normal text-fg-4">
                  {list.length} {list.length === 1 ? "title" : "titles"}
                  <svg viewBox="0 0 20 20" width="14" height="14" className="transition-transform group-open:rotate-180" aria-hidden>
                    <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </summary>
              <ul className="grid grid-cols-1 gap-x-6 border-t border-line/60 px-4 py-2 sm:grid-cols-2">
                {list.map((title) => (
                  <li key={title.id} className="flex h-12 items-center gap-3" title={title.description ?? undefined}>
                    <Icon src={title.icon} size={30} />
                    <span className="min-w-0 flex-1 truncate text-sm text-fg-2">{title.name}</span>
                    <span className="shrink-0 text-xs text-fg-4">{formatDate(new Date(title.completedAt))}</span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

function Icon({ src, size }: { src: string | null | undefined; size: number }) {
  const style = { width: size, height: size };
  return src ? (
    <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" className="block rounded-md border border-black/50" style={style} />
  ) : (
    <span className={cx("block rounded-md bg-raised")} style={style} aria-hidden />
  );
}
