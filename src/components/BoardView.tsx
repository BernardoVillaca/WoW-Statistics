import { SeasonSelect, StandingsFilters } from "@/components/controls";
import { ScopeLine } from "@/components/ScopeLine";
import { EXCLUDED_SPECS, SpecPicker } from "@/components/SpecPicker";
import { leaderboardTabs } from "@/components/leaderboardTabs";
import { Pagination, StandingsTable } from "@/components/StandingsTable";
import { Card, CardHeader, PageHeader, Tabs } from "@/components/ui";
import { formatInt } from "@/lib/format";
import { cutoffLabel, titleCutoff } from "@/lib/pvp";
import { coveredSpecs, isEmpty, parseSelection, toParams } from "@/lib/selection";
import { param, positiveInt, withScope } from "@/lib/urls";
import { BRACKET_LABEL, boardName, classColor, isSoloBracket, type Bracket, type Faction } from "@/lib/wow";
import { boardSizes, getBoards, getClasses, getCutoffs, getSpecs, getStandings, soloSpecRatings } from "@/server/queries";
import type { ResolvedScope, SearchParams } from "@/server/scope";

const PAGE_SIZE = 50;

/**
 * A leaderboard page: bracket tabs, the class/spec multi-select, name and faction filters, the
 * table and paging.
 *
 * Picks (?class=8,11&spec=priest-holy): on 3v3, 2v2 and RBG they filter the ladder; on Shuffle
 * and Blitz they choose which spec ladders to show, merged by rating (nothing picked: overall).
 */
export async function BoardView({
  scope,
  bracket,
  searchParams,
  basePath,
}: {
  scope: ResolvedScope;
  bracket: Bracket;
  searchParams: SearchParams;
  basePath: string;
}) {
  const solo = isSoloBracket(bracket);
  const [boards, classes, allSpecs, cutoffs] = await Promise.all([
    getBoards(scope.game, scope.region, scope.season),
    getClasses(scope.game),
    getSpecs(scope.game),
    getCutoffs(scope),
  ]);
  const sizes = solo ? await boardSizes(scope, bracket) : new Map<number, number>();
  // What can be picked: every spec but Guardian; on Shuffle/Blitz only specs with a ladder.
  const specs = allSpecs.filter((s) => !EXCLUDED_SPECS.has(s.key) && (!solo || sizes.has(s.id)));
  const selection = parseSelection(param(searchParams.class), param(searchParams.spec), specs);
  const picked = !isEmpty(selection);
  const covered = coveredSpecs(selection, specs);
  const pickedSpecs = specs.filter((s) => covered.includes(s.key));

  const factionParam = param(searchParams.faction);
  const faction: Faction | null = factionParam === "alliance" ? "ALLIANCE" : factionParam === "horde" ? "HORDE" : null;
  const query = (param(searchParams.q) ?? "").trim().slice(0, 24);
  const requestedPage = positiveInt(param(searchParams.page)) ?? 1;
  const kept = {
    faction: factionParam === "alliance" || factionParam === "horde" ? factionParam : null,
    q: query || null,
  };
  const pageParams = { ...kept, ...toParams(selection) };

  const boardNames = solo && picked ? pickedSpecs.map((s) => boardName(bracket, s.key)) : [boardName(bracket)];
  const shownBoards = boards.filter((b) => boardNames.includes(b.board));
  const entryCount = shownBoards.reduce((sum, b) => sum + b.entryCount, 0);

  const { rows, total } = shownBoards.length
    ? await getStandings(
        scope,
        boardNames,
        {
          // On Shuffle/Blitz the boards already are the picked specs.
          classIds: solo ? [] : selection.classIds,
          specIds: solo ? [] : specs.filter((s) => selection.specKeys.includes(s.key)).map((s) => s.id),
          faction,
          query: query || null,
        },
        requestedPage,
        PAGE_SIZE,
      )
    : { rows: [], total: 0 };
  // Players at or above their bracket's top-title line (per spec on Shuffle/Blitz, per faction
  // on Blitz/RBG). The overall Shuffle/Blitz board doesn't say which spec a row is, so it's the
  // spec ladder where the player has that same rating.
  const boardSpec = new Map(boards.map((b) => [b.board, b.specId]));
  const overallSpecs =
    solo && rows.some((row) => boardSpec.get(row.board) == null)
      ? await soloSpecRatings(scope, bracket, rows.map((row) => row.characterId))
      : [];
  const titledRows = rows.map((row) => {
    const specId =
      boardSpec.get(row.board) ??
      (solo ? overallSpecs.find((s) => s.characterId === row.characterId && s.rating === row.rating)?.specId ?? null : null);
    const line = titleCutoff(cutoffs, bracket, specId, row.faction);
    return { ...row, titled: line != null && row.rating >= line };
  });
  const titleName = cutoffs.find((c) => c.bracket === bracket);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pages);

  // Every bracket with players this season, in one row of tabs: 3v3, Shuffle, 2v2, Blitz, RBG, M+.
  const tabs = await leaderboardTabs(scope, bracket);

  // "3v3 Arena: Frost Mage" / "Solo Shuffle: Mage, Holy Priest +2"
  const names = [
    ...selection.classIds.map((id) => ({ text: classes.find((c) => c.id === id)?.name ?? "", classId: id })),
    ...specs
      .filter((s) => selection.specKeys.includes(s.key))
      .map((s) => ({ text: `${s.name} ${classes.find((c) => c.id === s.classId)?.name ?? ""}`, classId: s.classId })),
  ];

  return (
    <main className="container-page">
      <PageHeader
        eyebrow={<ScopeLine scope={scope} syncedAt={shownBoards[0]?.syncedAt ?? null} />}
        title={
          names.length ? (
            <>
              {BRACKET_LABEL[bracket]}:{" "}
              {names.slice(0, 2).map((n, i) => (
                <span key={n.text}>
                  {i > 0 && ", "}
                  <span style={{ color: classColor(n.classId) }}>{n.text}</span>
                </span>
              ))}
              {names.length > 2 && <span className="text-fg-3"> +{names.length - 2}</span>}
            </>
          ) : solo ? (
            `${BRACKET_LABEL[bracket]}: overall`
          ) : (
            `${BRACKET_LABEL[bracket]} leaderboard`
          )
        }
        actions={<SeasonSelect seasons={scope.seasons} value={scope.season} current={scope.currentSeason} />}
      />

      {tabs.length > 0 && <Tabs label="Brackets" items={tabs} />}
      <div className="mb-4">
        <SpecPicker
          classes={classes}
          specs={specs}
          selection={selection}
          hrefFor={(next) => withScope(basePath, scope, { ...kept, ...toParams(next) })}
          resetHref={withScope(basePath, scope, kept)}
        />
      </div>

      <Card>
        <CardHeader
          title={
            shownBoards.length
              ? entryCount > total
                ? `${formatInt(total)} of ${formatInt(entryCount)} players`
                : `${formatInt(total)} ${total === 1 ? "player" : "players"}`
              : "No leaderboard"
          }
          action={shownBoards.length ? <StandingsFilters initial={{ faction: kept.faction, query }} /> : undefined}
        />
        <StandingsTable
          rows={titledRows}
          titleLabel={titleName ? cutoffLabel(scope.game, titleName.title) : null}
          game={scope.game}
          region={scope.region}
          emptyTitle={shownBoards.length ? (entryCount ? "No players match these filters" : "Nobody is ranked here yet") : "Blizzard has no such leaderboard for this season"}
        />
        <Pagination page={page} pages={pages} hrefFor={(p) => withScope(basePath, scope, { ...pageParams, page: p > 1 ? p : null })} />
      </Card>
    </main>
  );
}
