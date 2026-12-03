import { StandingsFilters } from "@/components/controls";
import { EXCLUDED_SPECS, SpecPicker } from "@/components/SpecPicker";
import { Pagination } from "@/components/StandingsTable";
import { leaderboardTabs } from "@/components/leaderboardTabs";
import { PlayerName } from "@/components/PlayerName";
import { Card, CardHeader, EmptyState, FactionMark, PageHeader, Tabs, cx } from "@/components/ui";
import { formatInt, timeAgo } from "@/lib/format";
import { keyLabel } from "@/lib/mplus";
import { isEmpty, parseSelection, toParams } from "@/lib/selection";
import { param, positiveInt, withScope } from "@/lib/urls";
import { GAME_LABEL, REGION_LABEL, classColor, type Faction } from "@/lib/wow";
import { getClasses, getMythicCutoffs, getMythicSeason, getMythicStandings, getSpecs, type MythicRow } from "@/server/queries";
import type { ResolvedScope, SearchParams } from "@/server/scope";

const PAGE_SIZE = 50;

/**
 * The Mythic+ ladder (Retail, current season): same tabs, class/spec picker and filters as the
 * PvP boards. Picks match the spec of each player's best run. Ranks inside the top 0.1% title
 * line are gold.
 */
export async function MythicView({ scope, searchParams }: { scope: ResolvedScope; searchParams: SearchParams }) {
  const base = { ...scope, season: scope.currentSeason };
  const [season, classes, allSpecs, tabs] = await Promise.all([
    getMythicSeason(scope.region),
    getClasses("retail"),
    getSpecs("retail"),
    leaderboardTabs(base, "mplus"),
  ]);
  const specs = allSpecs.filter((s) => !EXCLUDED_SPECS.has(s.key));
  const selection = parseSelection(param(searchParams.class), param(searchParams.spec), specs);

  const factionParam = param(searchParams.faction);
  const faction: Faction | null = factionParam === "alliance" ? "ALLIANCE" : factionParam === "horde" ? "HORDE" : null;
  const query = (param(searchParams.q) ?? "").trim().slice(0, 24);
  const requestedPage = positiveInt(param(searchParams.page)) ?? 1;
  const kept = { faction: factionParam === "alliance" || factionParam === "horde" ? factionParam : null, q: query || null };
  const basePath = "/leaderboards/mplus";

  const [{ rows, total }, cutoffs] = season
    ? await Promise.all([
        getMythicStandings(
          scope.region,
          season.id,
          {
            classIds: selection.classIds,
            specIds: specs.filter((s) => selection.specKeys.includes(s.key)).map((s) => s.id),
            faction,
            query: query || null,
          },
          requestedPage,
          PAGE_SIZE,
        ),
        getMythicCutoffs(scope.region, season.id),
      ])
    : [{ rows: [], total: 0 }, []];
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pages);
  const titleLine = cutoffs.find((c) => c.key === "title")?.rating ?? null;

  const names = [
    ...selection.classIds.map((id) => ({ text: classes.find((c) => c.id === id)?.name ?? "", classId: id })),
    ...specs
      .filter((s) => selection.specKeys.includes(s.key))
      .map((s) => ({ text: `${s.name} ${classes.find((c) => c.id === s.classId)?.name ?? ""}`, classId: s.classId })),
  ];
  const seasonName = season?.name?.match(/\(([^)]+)\)/)?.[1] ?? season?.name ?? "Mythic+";

  return (
    <main className="container-page">
      <PageHeader
        eyebrow={
          <>
            {GAME_LABEL.retail} · {REGION_LABEL[scope.region]} · {seasonName}
            {season?.updatedAt ? ` · updated ${timeAgo(season.updatedAt)}` : ""}
          </>
        }
        title={
          names.length ? (
            <>
              Mythic+:{" "}
              {names.slice(0, 2).map((n, i) => (
                <span key={n.text}>
                  {i > 0 && ", "}
                  <span style={{ color: classColor(n.classId) }}>{n.text}</span>
                </span>
              ))}
              {names.length > 2 && <span className="text-fg-3"> +{names.length - 2}</span>}
            </>
          ) : (
            "Mythic+ leaderboard"
          )
        }
      />

      {tabs.length > 0 && <Tabs label="Brackets" items={tabs} />}
      <div className="mb-4">
        <SpecPicker
          classes={classes}
          specs={specs}
          selection={selection}
          hrefFor={(next) => withScope(basePath, base, { ...kept, ...toParams(next) })}
          resetHref={withScope(basePath, base, kept)}
        />
      </div>

      <Card>
        <CardHeader
          title={
            season
              ? !isEmpty(selection) || faction || query
                ? `${formatInt(total)} of ${formatInt(season.rated)} players`
                : `${formatInt(total)} ${total === 1 ? "player" : "players"}`
              : "No leaderboard"
          }
          action={season ? <StandingsFilters initial={{ faction: kept.faction, query }} /> : undefined}
        />
        <MythicTable rows={rows} region={scope.region} titleLine={titleLine} emptyTitle={season ? "No players match these filters" : "Mythic+ hasn't been read yet"} />
        <Pagination page={page} pages={pages} hrefFor={(p) => withScope(basePath, base, { ...kept, ...toParams(selection), page: p > 1 ? p : null })} />
      </Card>
    </main>
  );
}

function MythicTable({ rows, region, titleLine, emptyTitle }: { rows: MythicRow[]; region: ResolvedScope["region"]; titleLine: number | null; emptyTitle: string }) {
  if (!rows.length) return <EmptyState title={emptyTitle} />;
  // Same layout as the PvP boards: the player column a set share, the numbers centred.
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
              Best key
            </th>
            <th scope="col" className={cx(num, "hidden sm:table-cell")}>
              Dungeons
            </th>
            <th scope="col" className={cx(num, "hidden pr-4 sm:table-cell sm:pr-5")}>
              Last played
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const titled = titleLine != null && row.rating >= titleLine;
            return (
              <tr key={row.characterId} className="h-14 border-b border-line/70 last:border-0 hover:bg-hover/50">
                <td className={cx("tabular py-2 pl-4 pr-2 font-medium sm:pl-5", titled ? "text-gold" : "text-fg-3")} title={titled ? "Top 0.1%" : undefined}>
                  {formatInt(row.rank)}
                </td>
                <td className="py-2 pr-3">
                  <PlayerName player={row} game="retail" region={region} />
                </td>
                <td className="py-2 pr-3">
                  <FactionMark faction={row.faction} />
                </td>
                <td className="tabular py-2 pr-4 text-center font-semibold text-fg sm:pr-0">{formatInt(Math.round(row.rating))}</td>
                <td className="tabular hidden py-2 text-center text-fg-2 sm:table-cell">{keyLabel(row.bestLevel)}</td>
                <td className="tabular hidden py-2 text-center text-fg-3 sm:table-cell">{formatInt(row.dungeons)}</td>
                <td className="hidden py-2 pr-4 text-center text-xs whitespace-nowrap text-fg-4 sm:table-cell sm:pr-5">
                  {row.lastPlayed ? timeAgo(row.lastPlayed) : "–"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
