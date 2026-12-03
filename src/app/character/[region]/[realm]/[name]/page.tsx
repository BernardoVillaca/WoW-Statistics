import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Achievements } from "@/components/armory/Achievements";
import { Gear } from "@/components/armory/Gear";
import { IlvlProvider, ItemLevelToggle } from "@/components/armory/ItemLevel";
import { buildRatingCards, Ratings } from "@/components/armory/Ratings";
import { Stats } from "@/components/armory/Stats";
import { Talents } from "@/components/armory/Talents";
import { WaitForSnapshot } from "@/components/armory/WaitForSnapshot";
import { RatingChart, type Series } from "@/components/charts";
import { Card, CardHeader, EmptyState, FactionIcon, FactionMark, GameIcon, Pill } from "@/components/ui";
import { formatInt, timeAgo } from "@/lib/format";
import { characterHref, param, positiveInt, withScope } from "@/lib/urls";
// Not from the "use client" module: a server import of a constant from there is a client
// reference, not the string.
import { ILVL_COOKIE, cutoffLabel, pvpAverageItemLevel, pvpMarkers } from "@/lib/pvp";
import { BRACKET_LABEL, GAME_LABEL, REGION_LABEL, classColor, isGame, isRegion, type Game } from "@/lib/wow";
import { characterHistory, characterMythic, characterStandings, findCharacter, getAlts, getBoards, getCutoffs, getSeasons, getSpecs, getTalentTree, type CharacterStanding } from "@/server/queries";
import { Alts } from "@/components/armory/Alts";
import { MythicRuns } from "@/components/armory/Mythic";
import type { SearchParams } from "@/server/scope";
import { getSnapshot } from "@/server/snapshot";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ region: string; realm: string; name: string }>; searchParams: Promise<SearchParams> };

/** Route params may or may not arrive percent-encoded; names never contain a literal %. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function load({ params, searchParams }: Props) {
  const { region, realm, name } = await params;
  const gameParam = param((await searchParams).game);
  const game: Game = isGame(gameParam) ? gameParam : "retail";
  if (!isRegion(region)) return null;
  const character = await findCharacter(game, region, safeDecode(realm), safeDecode(name));
  return character ? { game, region, character } : null;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const found = await load(props);
  if (!found) return { title: "Player not found" };
  const c = found.character;
  return {
    title: `${c.name} – ${c.realmName ?? c.realmSlug} (${REGION_LABEL[found.region]})`,
    description: `${c.name}'s PvP ratings, gear, talents, achievements and rating history.`,
  };
}

const LINE_COLORS = ["#5aa9ff", "#f2c25b", "#4ade80", "#f472b6", "#a78bfa", "#fb923c"];

function standingLabel(row: CharacterStanding): string {
  return row.specName ? `${BRACKET_LABEL[row.bracket]} · ${row.specName}` : BRACKET_LABEL[row.bracket];
}

const SECTIONS = [
  { id: "ratings", label: "Ratings" },
  { id: "mplus", label: "Mythic+" },
  { id: "gear", label: "Gear" },
  { id: "talents", label: "Talents" },
  { id: "achievements", label: "Achievements" },
  { id: "alts", label: "Alts" },
  { id: "history", label: "History" },
];
const PVP_SECTIONS = new Set(["ratings", "achievements", "history"]);

export default async function CharacterPage(props: Props) {
  const found = await load(props);
  if (!found) notFound();
  const { game, region, character: c } = found;
  const wantedSpec = positiveInt(param((await props.searchParams).talents));

  const seasons = await getSeasons(game);
  const current = seasons.find((s) => s.isCurrent);
  const [standings, history, snapshot, specs, alts, cutoffs, boards, mythic] = await Promise.all([
    characterStandings(game, region, c.characterId),
    current ? characterHistory(game, region, c.characterId, current.id) : Promise.resolve([]),
    getSnapshot({ game, region, characterId: c.characterId }),
    getSpecs(game),
    current ? getAlts(game, region, c.characterId, current.id) : Promise.resolve(null),
    current ? getCutoffs({ game, region, season: current.id, currentSeason: current.id }) : Promise.resolve([]),
    current ? getBoards(game, region, current.id) : Promise.resolve([]),
    game === "retail" ? characterMythic(region, c.characterId) : Promise.resolve(null),
  ]);
  const details = snapshot.details;
  const loadouts = details?.loadouts ?? [];
  const shown = loadouts.find((l) => l.specId === wantedSpec) ?? loadouts.find((l) => l.active) ?? loadouts[0] ?? null;
  const layout = shown && game === "retail" ? await getTalentTree(game, shown.specId) : null;

  const now = standings.filter((row) => row.season === current?.id && !row.board.endsWith("-overall"));
  const past = standings.filter((row) => row.season !== current?.id && !row.board.endsWith("-overall"));

  const byBoard = new Map<string, Series>();
  const seasonHighs = new Map<string, number>();
  for (const point of history) {
    if (point.board.endsWith("-overall")) continue;
    seasonHighs.set(point.board, Math.max(seasonHighs.get(point.board) ?? 0, point.rating));
    const standing = now.find((row) => row.board === point.board);
    const series =
      byBoard.get(point.board) ??
      ({ key: point.board, label: standing ? standingLabel(standing) : point.board, color: LINE_COLORS[byBoard.size % LINE_COLORS.length]!, points: [] } as Series);
    series.points.push({ at: point.observedAt, rating: point.rating });
    byBoard.set(point.board, series);
  }

  const cards = buildRatingCards({
    game,
    ratings: details?.ratings ?? [],
    careerHighs: details?.careerHighs ?? {},
    ranks: new Map(now.map((row) => [row.board, { rank: row.rank, rating: row.rating, won: row.won, lost: row.lost }])),
    seasonHighs,
    specIcons: new Map(specs.map((s) => [s.id, { icon: s.iconUrl, name: s.name }])),
    specIdForBoard: (board) => now.find((row) => row.board === board)?.specId ?? null,
  });

  // A Mythic+ player with no PvP to show (never on a PvP ladder we keep, no rated games this
  // season, no career highs or titles) gets equipped item levels and no empty PvP cards.
  const playsPvp =
    standings.length > 0 ||
    !mythic ||
    (details != null && (details.ratings.length > 0 || Object.keys(details.careerHighs).length > 0 || details.achievements.highlights.length > 0));
  const color = classColor(c.classId);
  const markers = playsPvp ? pvpMarkers(game, current?.id) : null;
  const pvpLevel = details ? pvpAverageItemLevel(details.gear, markers) : null;
  const ilvlMode = (await cookies()).get(ILVL_COOKIE)?.value === "pve" ? "pve" : "pvp";
  const self = characterHref(game, region, c.realmSlug, c.name);
  const talentsHref = (specId: number) => {
    const active = loadouts.find((l) => l.active)?.specId;
    const base = specId === active ? self : `${self}${self.includes("?") ? "&" : "?"}talents=${specId}`;
    return `${base}#talents`;
  };

  return (
    <main className="container-page">
      <IlvlProvider initial={ilvlMode}>
      {/* Stays pinned under the site header while scrolling. Compact on phones: no title, race
          line or honor there. */}
      <div className="sticky top-[var(--site-header)] z-20 -mx-4 mb-4 border-b border-line bg-bg px-4 pt-3 pb-2.5 sm:-mx-6 sm:px-6 sm:pt-5 sm:pb-3">
        <div className="flex items-center gap-3 sm:gap-4">
          <GameIcon src={c.specIcon} alt={c.specName ?? ""} size={44} className="rounded-lg sm:hidden" />
          <GameIcon src={c.specIcon} alt={c.specName ?? ""} size={56} className="hidden rounded-lg sm:block" />
          <div className="min-w-0 flex-1">
            <p className="hidden truncate text-xs font-semibold uppercase tracking-[0.14em] text-accent sm:block">
              {GAME_LABEL[game]} · {REGION_LABEL[region]} · {c.realmName ?? c.realmSlug}
            </p>
            <h1 className="truncate text-xl font-semibold tracking-tight sm:mt-1 sm:text-3xl" style={{ color }}>
              <span className="sm:hidden">{c.name}</span>
              <span className="hidden sm:inline">{details?.activeTitle ?? c.name}</span>
            </h1>
            <p className="flex items-center gap-1.5 truncate text-xs text-fg-3 sm:hidden">
              {c.faction && <FactionIcon faction={c.faction} size={14} />}
              {c.realmName ?? c.realmSlug}
            </p>
            <p className="mt-1 hidden truncate text-sm text-fg-3 sm:block">
              {[c.level ? `Level ${c.level}` : null, c.race, c.specName && c.className ? `${c.specName} ${c.className}` : c.className, c.guild ? `<${c.guild}>` : null]
                .filter(Boolean)
                .join(" · ") || "Profile not loaded yet"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden sm:block">
              <FactionMark faction={c.faction} size={22} />
            </span>
            {playsPvp && details?.honorLevel != null && (
              <span className="hidden lg:block">
                <Pill>Honor level {formatInt(details.honorLevel)}</Pill>
              </span>
            )}
            {details?.itemLevel != null && <ItemLevelToggle pve={details.itemLevel} pvp={pvpLevel} />}
          </div>
        </div>

        <nav aria-label="Character sections" className="scroll-x -mx-1 mt-2.5 sm:mt-3">
          <ul className="flex min-w-max gap-1 px-1">
            {SECTIONS.filter(
              (s) =>
                (details || !["gear", "talents", "achievements"].includes(s.id)) &&
                (playsPvp || !PVP_SECTIONS.has(s.id)) &&
                (s.id !== "alts" || alts?.length) &&
                (s.id !== "mplus" || mythic),
            ).map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-sm font-medium text-fg-3 hover:bg-hover hover:text-fg">
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      {playsPvp && (
        <Card>
          <section id="ratings" className="char-section">
            <CardHeader title="Ratings" />
            <div className="px-4 py-4 sm:px-5">
              <Ratings cards={cards} />
            </div>
          </section>
        </Card>
      )}

      {mythic && (
        <Card className={playsPvp ? "mt-4" : undefined}>
          <section id="mplus" className="char-section">
            <CardHeader
              title="Mythic+"
              action={
                <span className="inline-flex h-8 items-center gap-3 text-sm">
                  <span className="tabular text-fg-3">
                    #{formatInt(mythic.rank)} <span className="text-fg-4">of {formatInt(mythic.rated)}</span>
                  </span>
                  <span className="tabular text-lg font-semibold text-fg">{formatInt(Math.round(mythic.rating))}</span>
                </span>
              }
            />
            <MythicRuns mythic={mythic} />
          </section>
        </Card>
      )}

      {details ? (
        <>
          <Card className="mt-4">
            <section id="gear" className="char-section">
              <CardHeader title="Gear" />
              <div className="px-4 py-4 sm:px-5">
                {details.gear.length ? (
                  <Gear gear={details.gear} render={details.render} alt={`${c.name}'s character model`} markers={markers} />
                ) : (
                  <p className="py-6 text-center text-sm text-fg-4">No gear returned for this character.</p>
                )}
                {details.stats && (
                  <div className="mt-5">
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-fg-2">Attributes</h3>
                    <Stats stats={details.stats} />
                  </div>
                )}
              </div>
            </section>
          </Card>

          <Card className="mt-4">
            <section id="talents" className="char-section">
              <CardHeader title="Talents" />
              <div className="px-4 py-4 sm:px-5">
                {shown ? (
                  <Talents loadouts={loadouts} current={shown} layout={layout} className={c.className} hrefFor={talentsHref} />
                ) : (
                  <p className="py-6 text-center text-sm text-fg-4">No talents returned for this character.</p>
                )}
              </div>
            </section>
          </Card>

          {playsPvp && (
            <Card className="mt-4">
              <section id="achievements" className="char-section">
                <CardHeader
                  title="PvP achievements"
                  action={
                    details.achievements.points != null ? (
                      <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gold/40 bg-gold/10 px-3 text-sm font-semibold text-gold">
                        <span className="tabular">{formatInt(details.achievements.points)}</span>
                        <span className="text-xs font-medium text-gold/80">points</span>
                      </span>
                    ) : undefined
                  }
                />
                <div className="px-4 py-4 sm:px-5">
                  <Achievements achievements={details.achievements} />
                </div>
              </section>
            </Card>
          )}
        </>
      ) : (
        <Card className="mt-4">
          {snapshot.pending ? (
            <>
              <EmptyState title="Reading gear and talents">
                This character&apos;s profile is being read for the first time. The page fills in by itself in a moment.
              </EmptyState>
              <WaitForSnapshot game={game} region={region} id={c.characterId} />
            </>
          ) : (
            <EmptyState title="Gear and talents unavailable">Blizzard has no public profile for this character. It may be hidden or recently renamed.</EmptyState>
          )}
        </Card>
      )}

      {alts && alts.length > 0 && (
        <Card className="mt-4">
          <section id="alts" className="char-section">
            <CardHeader title={`Alts (${formatInt(alts.length)})`} />
            <Alts
              alts={alts}
              game={game}
              region={region}
              brackets={[...new Set(boards.filter((b) => b.entryCount > 0).map((b) => b.bracket))]}
              cutoffs={cutoffs}
              specs={specs}
              titleLabel={cutoffs[0] ? cutoffLabel(game, cutoffs[0].title) : "Rank 1"}
            />
          </section>
        </Card>
      )}

      {playsPvp && (
        <>
          <Card className="mt-4">
            <section id="history" className="char-section">
              <CardHeader title="Rating this season" />
              <div className="px-4 py-4 sm:px-5">
                <RatingChart series={[...byBoard.values()]} />
              </div>
            </section>
          </Card>

          <Card className="mt-4">
            <CardHeader title="Past seasons" />
            {past.length ? (
              <ul className="divide-y divide-line/70">
                {past.map((row) => (
                  <li key={`${row.season}-${row.board}`} className="flex h-12 items-center gap-3 px-4 text-sm sm:px-5">
                    <span className="w-36 shrink-0 truncate text-fg-3 sm:w-48">{row.seasonName ?? `Season ${row.season}`}</span>
                    <span className="min-w-0 flex-1 truncate">{standingLabel(row)}</span>
                    <span className="tabular hidden w-20 text-right text-xs text-fg-4 sm:block">Rank {formatInt(row.rank)}</span>
                    <span className="tabular w-12 text-right font-semibold">{formatInt(row.rating)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="Not ranked in the seasons we kept" />
            )}
          </Card>
        </>
      )}

      <p className="mt-4 text-xs text-fg-4">
        Profile {snapshot.fetchedAt ? `read from Blizzard ${timeAgo(snapshot.fetchedAt)}` : "not read yet"}
        {snapshot.pending && snapshot.fetchedAt ? " (a refresh is on its way)" : ""}.{" "}
        <Link href={withScope("/", { game, region })} className="text-fg-3 hover:text-fg">
          Back to the leaderboards
        </Link>
      </p>
      </IlvlProvider>
    </main>
  );
}
