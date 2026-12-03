import type { CharacterStats, RatedStat } from "@/lib/armory";
import { formatInt } from "@/lib/format";

function pct(stat: RatedStat): string {
  return stat.percent == null ? "–" : `${stat.percent.toFixed(1)}%`;
}

/**
 * A few specs (Mistweaver, for one) report mastery in a unit that isn't a percentage; past
 * 200% show the rating instead of a number that looks broken.
 */
function mastery(stat: RatedStat): { value: string; hint: string | undefined } {
  if (stat.percent != null && stat.percent <= 200) return { value: pct(stat), hint: stat.rating != null ? `${formatInt(stat.rating)} rating` : undefined };
  return { value: formatInt(stat.rating), hint: "rating" };
}

export function Stats({ stats }: { stats: CharacterStats }) {
  const m = mastery(stats.mastery);
  const tiles: { label: string; value: string; hint?: string }[] = [
    { label: "Health", value: formatInt(stats.health) },
    { label: stats.powerType ?? "Power", value: formatInt(stats.power) },
    { label: stats.primary?.name ?? "Primary stat", value: formatInt(stats.primary?.value ?? null) },
    { label: "Stamina", value: formatInt(stats.stamina) },
    { label: "Critical strike", value: pct(stats.crit), hint: stats.crit.rating != null ? `${formatInt(stats.crit.rating)} rating` : undefined },
    { label: "Haste", value: pct(stats.haste), hint: stats.haste.rating != null ? `${formatInt(stats.haste.rating)} rating` : undefined },
    { label: "Mastery", value: m.value, hint: m.hint },
    {
      label: "Versatility",
      value: pct(stats.versatility),
      hint: stats.versatility.rating != null ? `${formatInt(stats.versatility.rating)} rating` : undefined,
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.label} className="bg-surface px-4 py-3">
          <dt className="text-xs font-medium uppercase tracking-wider text-fg-4">{tile.label}</dt>
          <dd className="tabular mt-0.5 text-lg font-semibold text-fg">{tile.value}</dd>
          <dd className="h-4 text-xs text-fg-4">{tile.hint ?? ""}</dd>
        </div>
      ))}
    </dl>
  );
}
