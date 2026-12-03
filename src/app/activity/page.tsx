import type { Metadata } from "next";
import Link from "next/link";
import { BarList, SlotLine } from "@/components/charts";
import { RatingRange } from "@/components/controls";
import { NoData } from "@/components/NoData";
import { PlayerName } from "@/components/PlayerName";
import { ScopeLine } from "@/components/ScopeLine";
import { Pagination } from "@/components/StandingsTable";
import { Card, CardHeader, Delta, EmptyState, PageHeader, Tabs, cx } from "@/components/ui";
import { formatInt, timeAgo, winRate } from "@/lib/format";
import { keyLabel } from "@/lib/mplus";
import { param, positiveInt, withScope } from "@/lib/urls";
import { BRACKET_SHORT, LEADERBOARD_ORDER, type Bracket } from "@/lib/wow";
import {
  ACTIVITY_WINDOWS,
  CLIMBER_MIN_RATING,
  getActivity,
  getActivityCounts,
  getActivityHistory,
  getActivityRatingBounds,
  getActivityTimeline,
  getBoards,
  getBracketPlayers,
  getHighestKeys,
  getMythicPlayers,
  lastSynced,
  type ActivePerson,
  type ActivityCount,
  type ActivityKey,
  type ActivityPlayer,
  type ActivitySlot,
  type BracketPlayer,
  type HighKey,
  type MythicPlayer,
  type RatingRange as Range,
} from "@/server/queries";
import { resolveScope, type SearchParams } from "@/server/scope";
import type { ResolvedScope } from "@/server/scope";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activity" };

const DEFAULT_WINDOW = 24;
const PAGE_SIZE = 50;
/** Rows per page of the side lists (most active, climbers, highest keys). */
const SIDE_SIZE = 10;
const BANDS = ["Under 1600", "1600–1799", "1800–2099", "2100–2399", "2400–2699", "2700+"];

type Tab = Bracket | "mplus" | null;

export default async function ActivityPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const resolved = await resolveScope(sp);
  if (!resolved) return <NoData />;
  // Activity only exists for the season being played.
  const scope: ResolvedScope = { ...resolved, season: resolved.currentSeason, seasonName: resolved.seasons.find((s) => s.isCurrent)?.name ?? resolved.seasonName };
  const retail = scope.game === "retail";

  const [boards, history, synced, bounds] = await Promise.all([
    getBoards(scope.game, scope.region, scope.season),
    getActivityHistory(scope),
    lastSynced(scope.game, scope.region, scope.season),
    getActivityRatingBounds(scope),
  ]);
  const available = LEADERBOARD_ORDER.filter((b) => boards.some((row) => row.bracket === b && row.entryCount > 0));
  const tabParam = param(sp.bracket);
  const tab: Tab = tabParam === "mplus" && retail ? "mplus" : (available.find((b) => b === tabParam) ?? null);

  // A window longer than the history behind it would undercount: it can't be picked yet. One
  // rule for every tab, so the counts on the tabs always agree with each other.
  const collected = retail ? Math.min(history.pvpHours, history.mplusHours) : history.pvpHours;
  const open = ACTIVITY_WINDOWS.filter((h) => h <= collected);
  const wanted = Number.parseInt(param(sp.period) ?? "", 10) || DEFAULT_WINDOW;
  const hours: number = [...open].reverse().find((h) => h <= wanted) ?? open[0] ?? ACTIVITY_WINDOWS[0];
  const requestedPage = positiveInt(param(sp.page)) ?? 1;
  // Pages of the two side lists, each on its own.
  const activePage = positiveInt(param(sp.ap)) ?? 1;
  const climbPage = positiveInt(param(sp.cp)) ?? 1;
  // Rating range: the slider runs from the lowest to the highest rating seen (all brackets); an
  // end left at its limit is open. Each bracket is filtered by its own rating.
  const wantMin = positiveInt(param(sp.min));
  const wantMax = positiveInt(param(sp.max));
  const range: Range = {
    min: bounds && wantMin != null && wantMin > bounds[0] ? Math.min(wantMin, bounds[1]) : null,
    max: bounds && wantMax != null && wantMax < bounds[1] ? Math.max(wantMax, bounds[0]) : null,
  };
  const filtered = range.min != null || range.max != null;

  const [counts, timeline, fetched] = await Promise.all([
    getActivityCounts(scope, hours, range),
    getActivityTimeline(scope, hours, range, tab),
    tab === "mplus"
      ? Promise.all([
          getMythicPlayers(scope.region, hours, requestedPage, PAGE_SIZE, range),
          getMythicPlayers(scope.region, hours, activePage, SIDE_SIZE, range, "runs"),
          getHighestKeys(scope.region, hours, range, climbPage, SIDE_SIZE),
        ]).then(([list, active, keys]) => ({ kind: "mplus" as const, list, active, keys }))
      : Promise.all([
          getActivity(scope, hours, range, tab, { active: activePage, climbers: climbPage, size: SIDE_SIZE }),
          getBracketPlayers(scope, hours, tab, requestedPage, PAGE_SIZE, range),
        ]).then(([activity, list]) => ({ kind: "pvp" as const, activity, list })),
  ]);
  const count = (key: ActivityKey): ActivityCount => counts.get(key) ?? { key, players: 0, characters: 0, matched: 0, games: 0 };
  // Fetched alongside the counts; a page past the end (an old link) falls back to the last one.
  let content = fetched;
  // Rows of the by-rating list: people in one bracket, or on All one row per person and bracket
  // (the brackets' people added up).
  const listRows = tab ? count(tab).players : available.reduce((sum, b) => sum + count(b).players, 0);
  const lastPage = Math.max(1, Math.ceil(listRows / PAGE_SIZE));
  if (requestedPage > lastPage) {
    if (content.kind === "mplus") content = { ...content, list: await getMythicPlayers(scope.region, hours, lastPage, PAGE_SIZE, range) };
    else content = { ...content, list: await getBracketPlayers(scope, hours, tab === "mplus" ? null : tab, lastPage, PAGE_SIZE, range) };
  }
  const page = Math.min(requestedPage, lastPage);
  // A new tab or window starts every list on its first page; paging one list keeps the others'.
  const hrefFor = (next: { tab?: Tab; hours?: number; page?: number; ap?: number; cp?: number }) => {
    const fresh = "tab" in next || "hours" in next;
    const keep = (value: number | undefined, current: number) => {
      const n = value ?? (fresh ? 1 : current);
      return n > 1 ? n : null;
    };
    return withScope("/activity", scope, {
      period: (next.hours ?? hours) === DEFAULT_WINDOW ? null : (next.hours ?? hours),
      bracket: "tab" in next ? next.tab : tab,
      page: keep(next.page, page),
      ap: keep(next.ap, activePage),
      cp: keep(next.cp, climbPage),
      min: range.min,
      max: range.max,
    });
  };

  const tabs = [
    { href: hrefFor({ tab: null }), label: "All", active: tab === null, count: count("all").players },
    ...available.map((b) => ({ href: hrefFor({ tab: b }), label: BRACKET_SHORT[b], active: tab === b, count: count(b).players })),
    ...(retail ? [{ href: hrefFor({ tab: "mplus" }), label: "M+", active: tab === "mplus", count: count("mplus").players }] : []),
  ];
  const unit = retail ? "players" : "characters";
  const pvpTab: Bracket | null = tab === "mplus" ? null : tab;

  return (
    <main className="container-page">
      <PageHeader eyebrow={<ScopeLine scope={scope} syncedAt={synced} />} title="Activity" />

      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <nav aria-label="Period" className="inline-flex h-9 rounded-lg border border-line bg-surface p-0.5">
          {ACTIVITY_WINDOWS.map((h) =>
            h <= collected ? (
              <Link
                key={h}
                href={hrefFor({ hours: h })}
                scroll={false}
                aria-current={h === hours ? "true" : undefined}
                className={cx("tabular inline-flex items-center rounded-md px-3 text-sm font-semibold transition-colors", h === hours ? "bg-raised text-fg" : "text-fg-3 hover:text-fg")}
              >
                {h}h
              </Link>
            ) : (
              <span
                key={h}
                aria-disabled="true"
                title={`Not enough history yet (${historyReady(history.pvpSince, h)})`}
                className="tabular inline-flex cursor-default items-center px-3 text-sm font-semibold text-fg-4/50"
              >
                {h}h
              </span>
            ),
          )}
        </nav>
        {bounds && <RatingRange bounds={bounds} value={[range.min ?? bounds[0], range.max ?? bounds[1]]} />}
      </div>

      <Tabs label="Brackets" items={tabs} />

      {/* Every tab: how many played each bracket, the selected one marked. */}
      <PlayersStrip
        retail={retail}
        hours={hours}
        counts={count}
        brackets={available}
        unit={unit}
        range={filtered ? range : null}
        active={tab ?? "all"}
        tabHref={(key) => (key === "pvp" ? null : hrefFor({ tab: key === "all" ? null : key }))}
      />

      {content.kind === "mplus" ? (
        <>
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Most active Mythic+ players" />
              <MythicActiveList rows={content.active.rows} scope={scope} offset={(activePage - 1) * SIDE_SIZE} />
              <Pagination page={activePage} pages={Math.ceil(content.active.total / SIDE_SIZE)} hrefFor={(p) => hrefFor({ ap: p })} />
            </Card>
            <Card>
              <CardHeader title="Highest keys" />
              <HighKeyList rows={content.keys.rows} scope={scope} offset={(climbPage - 1) * SIDE_SIZE} />
              <Pagination page={climbPage} pages={Math.ceil(content.keys.total / SIDE_SIZE)} hrefFor={(p) => hrefFor({ cp: p })} />
            </Card>
          </div>
          <Card className="mt-4">
            <CardHeader title={`Mythic+ players · last ${hours} hours (UTC)`} />
            <div className="px-4 py-4 sm:px-5">
              <Timeline slots={timeline} hours={hours} unit="players" games="runs" />
            </div>
          </Card>
          <MythicList scope={scope} hours={hours} summary={count("mplus")} list={content.list} page={page} hrefFor={(p) => hrefFor({ page: p })} />
        </>
      ) : (
        <>
          <PvpSections
            scope={scope}
            unit={unit}
            bracket={pvpTab}
            hours={hours}
            timeline={timeline}
            activity={content.activity}
            pages={{ active: activePage, climbers: climbPage }}
            hrefFor={hrefFor}
          />
          <BracketList
            scope={scope}
            hours={hours}
            bracket={pvpTab}
            summary={count(pvpTab ?? "pvp")}
            rowCount={listRows}
            list={content.list}
            unit={unit}
            page={page}
            hrefFor={(p) => hrefFor({ page: p })}
          />
        </>
      )}
    </main>
  );
}

function ratingLabel(range: Range): string {
  if (range.min != null && range.max != null) return `${formatInt(range.min)}–${formatInt(range.max)}`;
  return range.min != null ? `${formatInt(range.min)}+` : `up to ${formatInt(range.max)}`;
}

function historyReady(since: Date | null, hours: number): string {
  if (!since) return "no games yet";
  const at = new Date(since.getTime() + hours * 3_600_000);
  return `from ${at.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })} UTC`;
}

/** How many played each bracket in the window (people, alts merged), the total first. */
function PlayersStrip({
  retail,
  hours,
  counts,
  brackets,
  unit,
  range,
  active,
  tabHref,
}: {
  retail: boolean;
  hours: number;
  counts: (key: ActivityKey) => ActivityCount;
  brackets: Bracket[];
  unit: string;
  /** The rating filter, when one is set (shown in the title). */
  range: Range | null;
  /** The cell of the open tab. */
  active: ActivityKey;
  /** The tab a cell opens; null for the PvP subtotal, which has no tab. */
  tabHref: (key: ActivityKey) => string | null;
}) {
  const rows: { key: ActivityKey; label: string }[] = [
    { key: "all", label: "Total" },
    ...(retail ? [{ key: "pvp" as const, label: "PvP" }] : []),
    ...brackets.map((b) => ({ key: b, label: BRACKET_SHORT[b] })),
    ...(retail ? [{ key: "mplus" as const, label: "Mythic+" }] : []),
  ];
  const all = counts("all");
  const title = unit === "players" ? "Players" : "Characters";
  return (
    <Card>
      <CardHeader title={`${title} · last ${hours} hours${range ? ` · rated ${ratingLabel(range)}` : ""}`} />
      {/* One cell per bracket, side by side: two per row on phones, then even rows. Lines
          between cells only (the gaps show the line colour). */}
      <ul className={cx("grid grid-cols-2 gap-px bg-line", STRIP_COLUMNS[rows.length])}>
        {rows.map((row) => {
          const c = counts(row.key);
          const total = row.key === "all";
          const selected = row.key === active;
          const href = tabHref(row.key);
          const body = (
            <>
              <p className={cx("text-xs font-medium uppercase tracking-wider", selected ? "text-accent" : total ? "text-fg-2" : "text-fg-4")}>{row.label}</p>
              <p className="tabular mt-1.5 text-2xl font-semibold text-fg">{formatInt(c.players)}</p>
              {/* The total mixes PvP games and Mythic+ runs, so it shows players only. */}
              <p className={cx("tabular mt-1 text-xs text-fg-3", total && "invisible")} aria-hidden={total || undefined}>
                {formatInt(c.games)} {row.key === "mplus" ? "runs" : "games"}
              </p>
            </>
          );
          return (
            <li
              key={row.key}
              className={cx(
                "[&:last-child:nth-child(odd)]:col-span-2 sm:[&:last-child:nth-child(odd)]:col-span-1",
                total ? "bg-raised" : "bg-surface",
                selected && "shadow-[inset_0_-2px_0_var(--color-accent)]",
              )}
            >
              {href ? (
                <Link href={href} scroll={false} aria-current={selected ? "page" : undefined} className="block h-full px-4 py-4 transition-colors hover:bg-hover/60 sm:px-5">
                  {body}
                </Link>
              ) : (
                <div className="px-4 py-4 sm:px-5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {retail && (
        <p className="border-t border-line px-4 py-2.5 text-xs text-fg-4 sm:px-5">
          {formatInt(all.players)} players from {formatInt(all.characters)} characters
        </p>
      )}
    </Card>
  );
}

/** Who played most and climbed most, when, and at what rating: all PvP, or one bracket. */
function PvpSections({
  scope,
  unit,
  bracket,
  hours,
  timeline,
  activity,
  pages,
  hrefFor,
}: {
  scope: ResolvedScope;
  unit: string;
  bracket: Bracket | null;
  hours: number;
  timeline: ActivitySlot[];
  activity: Awaited<ReturnType<typeof getActivity>>;
  pages: { active: number; climbers: number };
  hrefFor: (next: { ap?: number; cp?: number }) => string;
}) {
  // All PvP (the All tab also counts Mythic+ in its timeline), or one bracket.
  const label = bracket ? BRACKET_SHORT[bracket] : "PvP";
  if (!activity.mostActive.rows.length) return null;
  return (
    <>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={scope.game === "retail" ? `Most active ${label} players` : `Most active ${label} characters`} />
          <PeopleList rows={activity.mostActive.rows} scope={scope} showBracket={!bracket} offset={(pages.active - 1) * SIDE_SIZE} />
          <Pagination page={pages.active} pages={Math.ceil(activity.mostActive.total / SIDE_SIZE)} hrefFor={(p) => hrefFor({ ap: p })} />
        </Card>
        <Card>
          <CardHeader title={`Biggest ${label} climbers · ${CLIMBER_MIN_RATING}+`} />
          <ClimberList rows={activity.climbers.rows} scope={scope} showBracket={!bracket} offset={(pages.climbers - 1) * SIDE_SIZE} />
          <Pagination page={pages.climbers} pages={Math.ceil(activity.climbers.total / SIDE_SIZE)} hrefFor={(p) => hrefFor({ cp: p })} />
        </Card>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={`${bracket ? label : "All"} ${unit} · last ${hours} hours (UTC)`} />
          <div className="px-4 py-4 sm:px-5">
            <Timeline slots={timeline} hours={hours} unit={unit} games="games" />
          </div>
        </Card>
        <Card>
          <CardHeader title={`${label} games by rating`} />
          <div className="px-4 py-4 sm:px-5">
            <BarList
              items={BANDS.map((band, i) => ({ key: band, label: band, value: activity.byRating.find((row) => row.band === i)?.games ?? 0 })).filter((item) => item.value > 0)}
            />
          </div>
        </Card>
      </div>
    </>
  );
}

/** Columns of the bracket strip from tablets up, by how many cells it has (Retail 8, Classic 5). */
const STRIP_COLUMNS: Record<number, string> = {
  4: "sm:grid-cols-4",
  5: "sm:grid-cols-5",
  6: "sm:grid-cols-3 lg:grid-cols-6",
  7: "sm:grid-cols-4 lg:grid-cols-7",
  8: "sm:grid-cols-4 lg:grid-cols-8",
};

const headCell = "w-px py-2.5 pr-3 text-right font-medium whitespace-nowrap";
const head = "border-b border-line text-left text-xs font-medium uppercase tracking-wider text-fg-4";

/** Everyone who played one bracket in the window, best rating first. */
function BracketList({
  scope,
  hours,
  bracket,
  summary,
  rowCount,
  list,
  unit,
  page,
  hrefFor,
}: {
  scope: ResolvedScope;
  hours: number;
  /** One bracket, or null for every PvP bracket (a row per person and bracket). */
  bracket: Bracket | null;
  summary: ActivityCount;
  rowCount: number;
  list: { rows: BracketPlayer[] };
  unit: string;
  page: number;
  hrefFor: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(rowCount / PAGE_SIZE));
  const current = Math.min(page, pages);
  const { rows } = list;
  return (
    <Card className="mt-4">
      <CardHeader title={`${formatInt(summary.players)} ${bracket ? "" : "PvP "}${unit} · ${formatInt(summary.games)} games`} />
      {rows.length ? (
        <div className="scroll-x">
          <table className="w-full min-w-[20rem] border-collapse text-sm">
            <thead>
              <tr className={head}>
                <th scope="col" className="w-11 py-2.5 pl-4 pr-2 font-medium sm:w-14 sm:pl-5">
                  #
                </th>
                <th scope="col" className="py-2.5 pr-3 font-medium">
                  Player
                </th>
                {!bracket && (
                  <th scope="col" className={cx(headCell, "text-left")}>
                    Bracket
                  </th>
                )}
                <th scope="col" className={headCell}>
                  Rating
                </th>
                <th scope="col" className={cx(headCell, "hidden sm:table-cell")}>
                  Change
                </th>
                <th scope="col" className={headCell}>
                  Games
                </th>
                <th scope="col" className={cx(headCell, "hidden md:table-cell")}>
                  Win
                </th>
                <th scope="col" className={cx(headCell, "hidden pr-4 sm:table-cell sm:pr-5")}>
                  Played
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <BracketRow key={`${row.characterId}-${row.bracket}`} row={row} position={(current - 1) * PAGE_SIZE + i + 1} scope={scope} showBracket={!bracket} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={`Nobody played ${bracket ? BRACKET_SHORT[bracket] : "PvP"} in the last ${hours} hours`} />
      )}
      <Pagination page={current} pages={pages} hrefFor={hrefFor} />
    </Card>
  );
}

function BracketRow({ row, position, scope, showBracket }: { row: BracketPlayer; position: number; scope: ResolvedScope; showBracket: boolean }) {
  return (
    <tr className="h-14 border-b border-line/70 last:border-0 hover:bg-hover/50">
      <td className="tabular py-2 pl-4 pr-2 font-medium text-fg-3 sm:pl-5">{formatInt(position)}</td>
      <td className="max-w-0 py-2 pr-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <PlayerName player={row} game={scope.game} region={scope.region} />
          </div>
          <Alts count={row.alts} />
        </div>
      </td>
      {showBracket && <td className="py-2 pr-3 text-xs whitespace-nowrap text-fg-3">{BRACKET_SHORT[row.bracket]}</td>}
      <td className="tabular py-2 pr-3 text-right font-semibold text-fg">{formatInt(row.rating)}</td>
      <td className="hidden py-2 pr-3 text-right sm:table-cell">
        <Delta value={row.change} className="text-sm" />
      </td>
      <td className="tabular py-2 pr-3 text-right whitespace-nowrap text-fg-2">
        {formatInt(row.games)}
        <span className="hidden text-xs text-fg-4 lg:inline">
          {" "}
          ({row.won}–{row.lost})
        </span>
      </td>
      <td className="tabular hidden py-2 pr-3 text-right text-xs text-fg-3 md:table-cell">{winRate(row.won, row.lost)}</td>
      <td className="hidden py-2 pr-4 text-right text-xs whitespace-nowrap text-fg-4 sm:table-cell sm:pr-5">{timeAgo(row.lastAt)}</td>
    </tr>
  );
}

/** Everyone who finished a key in the window, best Mythic+ rating first. */
function MythicList({
  scope,
  hours,
  summary,
  list,
  page,
  hrefFor,
}: {
  scope: ResolvedScope;
  hours: number;
  summary: ActivityCount;
  list: { rows: MythicPlayer[] };
  page: number;
  hrefFor: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(summary.players / PAGE_SIZE));
  const current = Math.min(page, pages);
  const { rows } = list;
  return (
    <Card>
      <CardHeader title={`${formatInt(summary.players)} players · ${formatInt(summary.games)} runs`} />
      {rows.length ? (
        <div className="scroll-x">
          <table className="w-full min-w-[20rem] border-collapse text-sm">
            <thead>
              <tr className={head}>
                <th scope="col" className="w-11 py-2.5 pl-4 pr-2 font-medium sm:w-14 sm:pl-5">
                  #
                </th>
                <th scope="col" className="py-2.5 pr-3 font-medium">
                  Player
                </th>
                <th scope="col" className={headCell}>
                  Rating
                </th>
                <th scope="col" className={headCell}>
                  Runs
                </th>
                <th scope="col" className={cx(headCell, "hidden sm:table-cell")}>
                  Best key
                </th>
                <th scope="col" className={cx(headCell, "hidden pr-4 sm:table-cell sm:pr-5")}>
                  Played
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <MythicRow key={row.characterId} row={row} position={(current - 1) * PAGE_SIZE + i + 1} scope={scope} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={`No keys seen in the last ${hours} hours`} />
      )}
      <Pagination page={current} pages={pages} hrefFor={hrefFor} />
    </Card>
  );
}

function MythicRow({ row, position, scope }: { row: MythicPlayer; position: number; scope: ResolvedScope }) {
  return (
    <tr className="h-14 border-b border-line/70 last:border-0 hover:bg-hover/50">
      <td className="tabular py-2 pl-4 pr-2 font-medium text-fg-3 sm:pl-5">{formatInt(position)}</td>
      <td className="max-w-0 py-2 pr-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <PlayerName player={row} game="retail" region={scope.region} />
          </div>
          <Alts count={row.alts} />
        </div>
      </td>
      <td className="tabular py-2 pr-3 text-right font-semibold text-fg">{row.rating != null ? formatInt(Math.round(row.rating)) : "–"}</td>
      <td className="tabular py-2 pr-3 text-right text-fg-2">{formatInt(row.runs)}</td>
      <td className="tabular hidden py-2 pr-3 text-right text-fg-2 sm:table-cell">{keyLabel(row.best)}</td>
      <td className="hidden py-2 pr-4 text-right text-xs whitespace-nowrap text-fg-4 sm:table-cell sm:pr-5">{timeAgo(row.lastAt)}</td>
    </tr>
  );
}

function Alts({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span className={cx("tabular shrink-0 text-xs text-fg-4", className)} title={`${count} more ${count === 1 ? "character" : "characters"} on the same account`}>
      +{count} {count === 1 ? "alt" : "alts"}
    </span>
  );
}

/** Who played most, one row per person and bracket. */
function PeopleList({ rows, scope, showBracket = true, offset = 0 }: { rows: ActivePerson[]; scope: ResolvedScope; showBracket?: boolean; offset?: number }) {
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[20rem] border-collapse text-sm">
        <thead>
          <tr className={head}>
            <th scope="col" className="w-8 py-2.5 pl-4 pr-2 font-medium sm:w-12 sm:pl-5">
              #
            </th>
            <th scope="col" className="py-2.5 pr-3 font-medium">
              Player
            </th>
            {showBracket && (
              <th scope="col" className={cx(headCell, "text-left")}>
                Bracket
              </th>
            )}
            <th scope="col" className={headCell}>
              Games
            </th>
            <th scope="col" className={cx(headCell, "hidden sm:table-cell")}>
              Win
            </th>
            <th scope="col" className={cx(headCell, "pr-4 sm:pr-5")}>
              Rating
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${row.characterId}-${row.bracket}`} className="h-14 border-b border-line/70 last:border-0 hover:bg-hover/50">
              <td className="tabular py-2 pl-4 pr-2 text-fg-4 sm:pl-5">{offset + i + 1}</td>
              <td className="max-w-0 py-2 pr-3">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <PlayerName player={row} game={scope.game} region={scope.region} />
                  </div>
                  <Alts count={row.alts} className="hidden sm:inline" />
                </div>
              </td>
              {showBracket && <td className="py-2 pr-3 text-xs whitespace-nowrap text-fg-3">{BRACKET_SHORT[row.bracket]}</td>}
              <td className="tabular py-2 pr-3 text-right font-semibold text-fg">{formatInt(row.games)}</td>
              <td className="tabular hidden py-2 pr-3 text-right text-xs text-fg-3 sm:table-cell">{winRate(row.won, row.lost)}</td>
              <td className="tabular py-2 pr-4 text-right text-fg-2 sm:pr-5">{formatInt(row.rating)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Biggest rating gains (from 1800 up), one row per character and leaderboard. */
function ClimberList({ rows, scope, showBracket = true, offset = 0 }: { rows: ActivityPlayer[]; scope: ResolvedScope; showBracket?: boolean; offset?: number }) {
  if (!rows.length) return <EmptyState title="Nobody yet" />;
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[20rem] border-collapse text-sm">
        <thead>
          <tr className={head}>
            <th scope="col" className="w-11 py-2.5 pl-4 pr-2 font-medium sm:w-12 sm:pl-5">
              #
            </th>
            <th scope="col" className="py-2.5 pr-3 font-medium">
              Player
            </th>
            {showBracket && (
              <th scope="col" className={cx(headCell, "text-left")}>
                Bracket
              </th>
            )}
            <th scope="col" className={headCell}>
              Change
            </th>
            <th scope="col" className={cx(headCell, "pr-4 sm:pr-5")}>
              Rating
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${row.characterId}-${row.board}`} className="h-14 border-b border-line/70 last:border-0 hover:bg-hover/50">
              <td className="tabular py-2 pl-4 pr-2 text-fg-4 sm:pl-5">{offset + i + 1}</td>
              <td className="max-w-0 py-2 pr-3">
                <PlayerName player={row} game={scope.game} region={scope.region} />
              </td>
              {showBracket && <td className="py-2 pr-3 text-xs whitespace-nowrap text-fg-3">{BRACKET_SHORT[row.bracket]}</td>}
              <td className="py-2 pr-3 text-right">
                <Delta value={row.ratingChange} className="text-sm font-semibold" />
              </td>
              <td className="tabular py-2 pr-4 text-right text-fg-2 sm:pr-5">{formatInt(row.rating)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Who ran the most keys, one row per person (alts' runs added up). */
function MythicActiveList({ rows, scope, offset = 0 }: { rows: MythicPlayer[]; scope: ResolvedScope; offset?: number }) {
  if (!rows.length) return <EmptyState title="Nobody yet" />;
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[20rem] border-collapse text-sm">
        <thead>
          <tr className={head}>
            <th scope="col" className="w-8 py-2.5 pl-4 pr-2 font-medium sm:w-12 sm:pl-5">
              #
            </th>
            <th scope="col" className="py-2.5 pr-3 font-medium">
              Player
            </th>
            <th scope="col" className={headCell}>
              Runs
            </th>
            <th scope="col" className={cx(headCell, "hidden sm:table-cell")}>
              Best key
            </th>
            <th scope="col" className={cx(headCell, "pr-4 sm:pr-5")}>
              Rating
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.characterId} className="h-14 border-b border-line/70 last:border-0 hover:bg-hover/50">
              <td className="tabular py-2 pl-4 pr-2 text-fg-4 sm:pl-5">{offset + i + 1}</td>
              <td className="max-w-0 py-2 pr-3">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <PlayerName player={row} game="retail" region={scope.region} />
                  </div>
                  <Alts count={row.alts} className="hidden sm:inline" />
                </div>
              </td>
              <td className="tabular py-2 pr-3 text-right font-semibold text-fg">{formatInt(row.runs)}</td>
              <td className="tabular hidden py-2 pr-3 text-right text-fg-2 sm:table-cell">{keyLabel(row.best)}</td>
              <td className="tabular py-2 pr-4 text-right text-fg-2 sm:pr-5">{row.rating != null ? formatInt(Math.round(row.rating)) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The highest timed keys in the window, one per person. */
function HighKeyList({ rows, scope, offset = 0 }: { rows: HighKey[]; scope: ResolvedScope; offset?: number }) {
  if (!rows.length) return <EmptyState title="Nobody yet" />;
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[20rem] border-collapse text-sm">
        <thead>
          <tr className={head}>
            <th scope="col" className="w-8 py-2.5 pl-4 pr-2 font-medium sm:w-12 sm:pl-5">
              #
            </th>
            <th scope="col" className="py-2.5 pr-3 font-medium">
              Player
            </th>
            <th scope="col" className={cx(headCell, "hidden text-left sm:table-cell")}>
              Dungeon
            </th>
            <th scope="col" className={headCell}>
              Key
            </th>
            <th scope="col" className={cx(headCell, "pr-4 sm:pr-5")}>
              Rating
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.characterId} className="h-14 border-b border-line/70 last:border-0 hover:bg-hover/50">
              <td className="tabular py-2 pl-4 pr-2 text-fg-4 sm:pl-5">{offset + i + 1}</td>
              <td className="max-w-0 py-2 pr-3">
                <PlayerName player={row} game="retail" region={scope.region} />
              </td>
              <td className="hidden max-w-40 truncate py-2 pr-3 text-xs text-fg-3 sm:table-cell" title={row.dungeon ?? undefined}>
                {row.dungeon ?? "–"}
              </td>
              <td className="tabular py-2 pr-3 text-right font-semibold text-fg">{keyLabel(row.level)}</td>
              <td className="tabular py-2 pr-4 text-right text-fg-2 sm:pr-5">{row.rating != null ? formatInt(Math.round(row.rating)) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The window in six slots on round clock times (UTC), the last one still running. */
function Timeline({ slots, hours, unit, games }: { slots: ActivitySlot[]; hours: number; unit: string; games: "games" | "runs" }) {
  const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const clock = (d: Date) => `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  const size = (hours / 6) * 3_600_000;
  const points = slots.map((slot, i) => {
    const end = new Date(slot.start.getTime() + size);
    const running = i === slots.length - 1;
    return {
      key: slot.start.toISOString(),
      label: hours >= 48 ? `${day(slot.start)} ${clock(slot.start)}` : clock(slot.start),
      value: slot.players,
      hint: `${day(slot.start)} ${clock(slot.start)}–${clock(end)}${running ? " (so far)" : ""} · ${formatInt(slot.games)} ${games}`,
      partial: running,
    };
  });
  return <SlotLine points={points} valueLabel={unit} />;
}
