import type { Metadata } from "next";
import { BarList, Columns, type BarItem } from "@/components/charts";
import { ParamSelect, SeasonSelect } from "@/components/controls";
import { NoData } from "@/components/NoData";
import { ScopeLine } from "@/components/ScopeLine";
import { RankSwitch, SpecRidgeline, type RidgeRow } from "@/components/SpecRidgeline";
import { Card, CardHeader, FactionIcon, GameIcon, PageHeader, StatTile } from "@/components/ui";
import { formatInt, percent } from "@/lib/format";
import { cutoffLabel } from "@/lib/pvp";
import { SPEC_BUCKET, defaultSpecRank, parseSpecRank } from "@/lib/ridgeline";
import { param, positiveInt, withScope } from "@/lib/urls";
import { BRACKETS, BRACKET_LABEL, ROLES, ROLE_LABEL, UNKNOWN_CLASS_COLOR, classColor, isRole, isSoloBracket, specRole, type Bracket } from "@/lib/wow";
import { getBoards, getClasses, getCutoffs, getRepresentation, getSpecRatings, getSpecs, lastSynced } from "@/server/queries";
import { resolveScope, type SearchParams } from "@/server/scope";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Class and spec statistics" };

const MIN_RATINGS = [0, 1800, 2100, 2400, 2700];
const HISTOGRAM_BUCKET = 100;

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const scope = await resolveScope(sp);
  if (!scope) return <NoData />;

  const boards = await getBoards(scope.game, scope.region, scope.season);
  const available = BRACKETS.filter((b) => boards.some((row) => row.bracket === b && row.entryCount > 0));
  const fallback: Bracket = available.includes("shuffle") ? "shuffle" : (available[0] ?? "3v3");
  const wanted = param(sp.bracket);
  const bracket: Bracket = available.find((b) => b === wanted) ?? fallback;
  const minRating = MIN_RATINGS.includes(positiveInt(param(sp.min)) ?? 0) ? (positiveInt(param(sp.min)) ?? 0) : 0;
  const roleParam = param(sp.role);
  const role = isRole(roleParam) ? roleParam : null;
  const defaultRank = defaultSpecRank(isSoloBracket(bracket));
  const rank = parseSpecRank(param(sp.rank), defaultRank);

  const [classes, specs] = await Promise.all([getClasses(scope.game), getSpecs(scope.game)]);
  const slice = { bracket, minRating, specIds: role ? specs.filter((s) => specRole(scope.game, s) === role).map((s) => s.id) : null };
  const [{ specs: specCounts, factions, buckets }, specRatings, cutoffs, synced] = await Promise.all([
    getRepresentation(scope, slice),
    getSpecRatings(scope, slice),
    getCutoffs(scope),
    lastSynced(scope.game, scope.region, scope.season),
  ]);

  const total = specCounts.reduce((sum, row) => sum + row.count, 0);
  const specById = new Map(specs.map((s) => [s.id, s]));
  const classById = new Map(classes.map((c) => [c.id, c]));

  const specItems: BarItem[] = specCounts
    .filter((row) => row.specId != null && specById.has(row.specId))
    .map((row) => {
      const spec = specById.get(row.specId!)!;
      const cls = classById.get(spec.classId);
      return {
        key: String(spec.id),
        value: row.count,
        color: classColor(spec.classId),
        label: (
          <span className="flex items-center gap-2">
            <GameIcon src={spec.iconUrl} alt="" size={18} />
            <span className="truncate" style={{ color: classColor(spec.classId) }}>
              {spec.name} {cls?.name}
            </span>
          </span>
        ),
      };
    })
    .sort((a, b) => b.value - a.value);
  const unknownSpec = specCounts.filter((row) => row.specId == null || !specById.has(row.specId)).reduce((s, r) => s + r.count, 0);
  if (unknownSpec) {
    specItems.push({ key: "unknown", value: unknownSpec, color: UNKNOWN_CLASS_COLOR, label: <span className="text-fg-4">Spec not loaded yet</span> });
  }

  const classTotals = new Map<number | null, number>();
  for (const row of specCounts) {
    const classId = row.classId ?? (row.specId != null ? specById.get(row.specId)?.classId ?? null : null);
    classTotals.set(classId, (classTotals.get(classId) ?? 0) + row.count);
  }
  const classItems: BarItem[] = [...classTotals.entries()]
    .map(([classId, value]) => ({
      key: String(classId ?? "unknown"),
      value,
      color: classColor(classId),
      label: classId ? (
        <span className="flex items-center gap-2">
          <GameIcon src={classById.get(classId)?.iconUrl} alt="" size={18} />
          <span style={{ color: classColor(classId) }}>{classById.get(classId)?.name ?? `Class ${classId}`}</span>
        </span>
      ) : (
        <span className="text-fg-4">Class not loaded yet</span>
      ),
    }))
    .sort((a, b) => (a.key === "unknown" ? 1 : b.key === "unknown" ? -1 : b.value - a.value));

  const alliance = factions.find((f) => f.faction === "ALLIANCE")?.count ?? 0;
  const horde = factions.find((f) => f.faction === "HORDE")?.count ?? 0;
  const topSpec = specItems.find((item) => item.key !== "unknown");
  const topSpecRow = topSpec ? specById.get(Number(topSpec.key)) : null;

  // Players per 100 rating, gaps filled so columns line up with the rating scale; each column
  // knows what share of players is at or above it.
  const bucketCounts = new Map(buckets.map((b) => [b.from, b.count]));
  const firstBucket = buckets[0]?.from ?? 0;
  const lastBucket = buckets[buckets.length - 1]?.from ?? 0;
  const bucketItems: { key: string; label: string; value: number; hint: string }[] = [];
  let above = total;
  for (let from = firstBucket; buckets.length && from <= lastBucket; from += HISTOGRAM_BUCKET) {
    const value = bucketCounts.get(from) ?? 0;
    bucketItems.push({ key: String(from), label: String(from), value, hint: `top ${percent(above, total)}` });
    above -= value;
  }
  const labelEvery = Math.max(1, Math.ceil(bucketItems.length / 10));
  const span = bucketItems.length * HISTOGRAM_BUCKET;
  const histogramMarkers = [
    ...new Map(
      cutoffs
        .filter((c) => c.bracket === bracket && c.specId == null && c.rating >= firstBucket && c.rating < firstBucket + span)
        .map((c) => {
          const label = `${cutoffLabel(scope.game, c.title)} ${formatInt(c.rating)}`;
          return [label, { at: (c.rating - firstBucket) / span, label }] as const;
        }),
    ).values(),
  ];

  // Rating by spec, with each spec's own rank-one cutoff on Shuffle and Blitz.
  const specCutoff = new Map<number, number>();
  let specCutoffTitle: string | null = null;
  for (const c of cutoffs) {
    if (c.bracket !== bracket || c.specId == null) continue;
    specCutoff.set(c.specId, Math.max(specCutoff.get(c.specId) ?? 0, c.rating));
    specCutoffTitle = c.title;
  }
  const ridgeRows: RidgeRow[] = specRatings
    .filter((row) => specById.has(row.specId))
    .map((row) => {
      const spec = specById.get(row.specId)!;
      return {
        key: String(spec.id),
        name: `${spec.name} ${classById.get(spec.classId)?.name ?? ""}`.trim(),
        icon: spec.iconUrl,
        color: classColor(spec.classId),
        count: row.count,
        at: row.at,
        buckets: row.buckets,
        cutoff: specCutoff.get(spec.id) ?? null,
      };
    });
  const pageParams = { bracket: bracket === fallback ? null : bracket, min: minRating || null, role };

  return (
    <main className="container-page">
      <PageHeader
        eyebrow={<ScopeLine scope={scope} syncedAt={synced} />}
        title="Class and spec statistics"
        actions={<SeasonSelect seasons={scope.seasons} value={scope.season} current={scope.currentSeason} />}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <ParamSelect
          name="bracket"
          label="Bracket"
          value={bracket}
          defaultValue={fallback}
          className="w-52"
          options={available.map((b) => ({ value: b, label: BRACKET_LABEL[b] }))}
        />
        <ParamSelect
          name="min"
          label="Rating"
          value={String(minRating)}
          defaultValue="0"
          className="w-32"
          options={MIN_RATINGS.map((r) => ({ value: String(r), label: r ? `${r}+` : "Everyone" }))}
        />
        <ParamSelect
          name="role"
          label="Role"
          value={role ?? "all"}
          defaultValue="all"
          className="w-32"
          options={[{ value: "all", label: "All" }, ...ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))]}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Players counted" value={formatInt(total)} hint={minRating ? `${minRating}+` : undefined} />
        <StatTile
          label="Most played"
          value={<span style={{ color: topSpecRow ? classColor(topSpecRow.classId) : undefined }}>{topSpecRow?.name ?? "–"}</span>}
          hint={topSpecRow ? `${classById.get(topSpecRow.classId)?.name} · ${percent(topSpec!.value, total)}` : undefined}
        />
        <StatTile
          label={
            <>
              <FactionIcon faction="ALLIANCE" size={20} />
            </>
          }
          value={percent(alliance, alliance + horde)}
          hint={`${formatInt(alliance)} players`}
        />
        <StatTile
          label={
            <>
              <FactionIcon faction="HORDE" size={20} />
            </>
          }
          value={percent(horde, alliance + horde)}
          hint={`${formatInt(horde)} players`}
        />
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Rating by spec"
          action={<RankSwitch rank={rank} hrefFor={(r) => withScope("/statistics", scope, { ...pageParams, rank: r === defaultRank ? null : r })} />}
        />
        <div className="px-4 py-4 sm:px-5">
          <SpecRidgeline
            rows={ridgeRows}
            rank={rank}
            bucket={SPEC_BUCKET}
            minRating={minRating}
            cutoffLabel={specCutoffTitle ? cutoffLabel(scope.game, specCutoffTitle) : "Rank 1"}
          />
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Specs" />
          <div className="px-4 py-4 sm:px-5">
            <BarList items={specItems} total={total} />
          </div>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Classes" />
            <div className="px-4 py-4 sm:px-5">
              <BarList items={classItems} total={total} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Rating distribution" />
            <div className="px-4 py-4 sm:px-5">
              {bucketItems.length ? (
                <Columns items={bucketItems} labelEvery={labelEvery} markers={histogramMarkers} />
              ) : (
                <p className="py-8 text-center text-sm text-fg-4">No data yet</p>
              )}
            </div>
          </Card>
        </div>
      </div>
    </main>
  );
}
