import type { Metadata } from "next";
import { SeasonSelect } from "@/components/controls";
import { NoData } from "@/components/NoData";
import { ScopeLine } from "@/components/ScopeLine";
import { Card, CardHeader, EmptyState, FactionMark, GameIcon, PageHeader } from "@/components/ui";
import { formatInt } from "@/lib/format";
import { BRACKETS, BRACKET_LABEL, classColor, type Bracket, type Faction } from "@/lib/wow";
import { getCutoffs, getMythicCutoffs, getMythicSeason, type CutoffRow } from "@/server/queries";
import { resolveScope, type SearchParams } from "@/server/scope";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Title cutoffs" };

function bracketTitle(bracket: string): string {
  return (BRACKETS as readonly string[]).includes(bracket) ? BRACKET_LABEL[bracket as Bracket] : bracket;
}

export default async function CutoffsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const scope = await resolveScope(await searchParams);
  if (!scope) return <NoData />;
  const [cutoffs, mythic] = await Promise.all([getCutoffs(scope), scope.game === "retail" ? getMythicSeason(scope.region) : Promise.resolve(null)]);
  // Mythic+ lines are for the current season only.
  const mythicLines = mythic && scope.season === scope.currentSeason ? await getMythicCutoffs(scope.region, mythic.id) : [];
  const order = (bracket: string) => {
    const i = (BRACKETS as readonly string[]).indexOf(bracket);
    return i === -1 ? 99 : i;
  };
  const groups = [...new Set(cutoffs.map((c) => c.bracket))].sort((a, b) => order(a) - order(b));

  return (
    <main className="container-page">
      <PageHeader
        eyebrow={<ScopeLine scope={scope} />}
        title="Title cutoffs"
        actions={<SeasonSelect seasons={scope.seasons} value={scope.season} current={scope.currentSeason} />}
      />
      {!groups.length && !mythicLines.length && (
        <Card>
          <EmptyState title="No cutoffs published yet">Blizzard publishes cutoffs a few weeks into each season.</EmptyState>
        </Card>
      )}
      <div className="flex flex-col gap-4">
        {groups.map((bracket) => {
          const rows = cutoffs.filter((c) => c.bracket === bracket);
          return rows.some((c) => c.specId != null) ? (
            <SpecCutoffs key={bracket} title={bracketTitle(bracket)} rows={rows} />
          ) : (
            <Card key={bracket}>
              <CardHeader title={bracketTitle(bracket)} />
              <ul className="divide-y divide-line/70">
                {rows.map((row) => (
                  <li key={`${row.title}-${row.faction}`} className="flex h-12 items-center justify-between gap-3 px-4 text-sm sm:px-5">
                    <span className="min-w-0 truncate text-fg-2">{row.title}</span>
                    <span className="flex shrink-0 items-center gap-4">
                      <FactionMark faction={row.faction} />
                      <span className="tabular w-12 text-right font-semibold">{formatInt(row.rating)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
        {mythicLines.length > 0 && (
          <Card>
            <CardHeader title="Mythic+" />
            <ul className="divide-y divide-line/70">
              {mythicLines.map((line) => (
                <li key={line.key} className="flex h-12 items-center justify-between gap-3 px-4 text-sm sm:px-5">
                  <span className={line.key === "title" ? "min-w-0 truncate font-medium text-gold" : "min-w-0 truncate text-fg-2"}>{line.name}</span>
                  <span className="flex shrink-0 items-center gap-4">
                    <span className="tabular text-xs text-fg-4">{formatInt(line.players)} players</span>
                    <span className="tabular w-12 text-right font-semibold">{formatInt(Math.round(line.rating))}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </main>
  );
}

/** One row per spec; a column per faction when the title differs by faction. */
function SpecCutoffs({ title, rows }: { title: string; rows: CutoffRow[] }) {
  const factions = [...new Set(rows.map((r) => r.faction))].sort() as (Faction | null)[];
  const split = factions.some((f) => f != null);
  const columns: (Faction | null)[] = split ? (["ALLIANCE", "HORDE"] as Faction[]) : [null];
  const bySpec = new Map<number, { row: CutoffRow; ratings: Map<Faction | null, number> }>();
  for (const row of rows) {
    if (row.specId == null) continue;
    const entry = bySpec.get(row.specId) ?? { row, ratings: new Map() };
    entry.ratings.set(row.faction, row.rating);
    bySpec.set(row.specId, entry);
  }
  const specs = [...bySpec.values()].sort((a, b) => Math.max(...b.ratings.values()) - Math.max(...a.ratings.values()));
  const titles = [...new Set(rows.map((r) => r.title.split(":")[0]))].join(" / ");
  const max = Math.max(...rows.map((r) => r.rating), 1);

  return (
    <Card>
      <CardHeader title={title} description={titles} />
      <div className="scroll-x">
        <table className="w-full min-w-[20rem] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs font-medium uppercase tracking-wider text-fg-4">
              <th scope="col" className="py-2.5 pl-4 pr-3 font-medium sm:pl-5">
                Spec
              </th>
              {columns.map((faction) => (
                <th key={faction ?? "all"} scope="col" className="py-2.5 pr-4 text-right font-medium sm:pr-5">
                  {faction ? <FactionMark faction={faction} /> : "Rating"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {specs.map(({ row, ratings }) => (
              <tr key={row.specId} className="h-11 border-b border-line/70 last:border-0">
                <td className="py-1.5 pl-4 pr-3 sm:pl-5">
                  <span className="flex items-center gap-2.5">
                    <GameIcon src={row.specIcon} alt="" size={22} />
                    <span className="truncate font-medium" style={{ color: classColor(row.classId) }}>
                      {row.specName} {row.className}
                    </span>
                  </span>
                </td>
                {columns.map((faction) => {
                  const rating = ratings.get(faction);
                  return (
                    <td key={faction ?? "all"} className="py-1.5 pr-4 sm:pr-5">
                      <span className="flex items-center justify-end gap-3">
                        <span className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-raised sm:block">
                          <span className="block h-full rounded-full bg-accent/70" style={{ width: `${((rating ?? 0) / max) * 100}%` }} />
                        </span>
                        <span className="tabular w-12 text-right font-semibold">{formatInt(rating ?? null)}</span>
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
