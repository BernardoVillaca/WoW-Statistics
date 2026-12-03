/** Pure helpers behind the "rating by spec" chart (shared by the server query and the component). */

/** The ranks compared between specs: the rating of each spec's #1, #10, #100 and #1000 player. */
export const SPEC_RANKS = [1, 10, 100, 1000] as const;
export type SpecRank = (typeof SPEC_RANKS)[number];
export function parseSpecRank(value: string | undefined, fallback: SpecRank): SpecRank {
  return SPEC_RANKS.find((r) => String(r) === value) ?? fallback;
}

/** Ratings per spec are counted in buckets this wide. */
export const SPEC_BUCKET = 50;

export type RatingBucket = { from: number; count: number };

/**
 * The rating range worth drawing for the compared rank: from the lowest typical spec (Tukey's
 * lower fence, so a few near-empty tank ladders don't squash everyone else; those get an edge
 * arrow) to the best player. Never below the page's rating floor.
 */
export function ridgeDomain(rows: { at: Record<SpecRank, number | null> }[], rank: SpecRank, minRating: number): [number, number] {
  let values = rows.map((row) => row.at[rank]).filter((r): r is number => r != null);
  // Nobody has this many players: use whatever depth each spec has.
  if (!values.length) values = rows.map((row) => row.at[1000] ?? row.at[100] ?? row.at[10] ?? row.at[1]).filter((r): r is number => r != null);
  values.sort((a, b) => a - b);
  const q = (p: number) => values[Math.min(values.length - 1, Math.floor(values.length * p))] ?? 0;
  const low = values.length >= 4 ? Math.max(values[0]!, q(0.25) - 1.5 * (q(0.75) - q(0.25))) : (values[0] ?? 0);
  const high = Math.max(0, ...rows.map((row) => row.at[1] ?? 0));
  const lo = Math.max(Math.floor(minRating / 100) * 100, Math.floor(low / 100) * 100 - 100);
  const hi = Math.max(lo + 200, Math.ceil(high / 100) * 100);
  return [lo, hi];
}

/** Team ladders only publish the top 5,000, so most specs never reach a #100 there. */
export function defaultSpecRank(solo: boolean): SpecRank {
  return solo ? 100 : 10;
}

export function axisTicks(lo: number, hi: number): number[] {
  const span = hi - lo;
  const step = span <= 800 ? 100 : span <= 1600 ? 200 : span <= 3000 ? 500 : 1000;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
  return ticks;
}

/** Closed area through the bucket centres, scaled to the row's own peak (viewBox 1000 x 100). */
export function ridgePath(buckets: RatingBucket[], size: number, lo: number, hi: number): string {
  const counts = new Map(buckets.map((b) => [b.from, b.count]));
  const first = Math.floor(lo / size) * size;
  const points: [number, number][] = [];
  for (let from = first; from < hi; from += size) points.push([from + size / 2, counts.get(from) ?? 0]);
  const peak = Math.max(1, ...points.map(([, count]) => count));
  const x = (rating: number) => Math.min(1000, Math.max(0, ((rating - lo) / (hi - lo)) * 1000));
  const y = (count: number) => 100 - (count / peak) * 90;
  const line = points.map(([rating, count]) => `L${x(rating).toFixed(1)},${y(count).toFixed(1)}`).join("");
  return `M0,100${line}L1000,100Z`;
}
