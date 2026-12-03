import { formatInt, winRate } from "@/lib/format";
import { ratingColor, type BracketRating, type CareerHighs } from "@/lib/pvp";
import { BRACKET_LABEL, BRACKET_SHORT, type Game } from "@/lib/wow";
import { GameIcon } from "@/components/ui";

export type RatingCard = {
  key: string;
  label: string;
  icon: string | null;
  rating: number | null;
  won: number;
  lost: number;
  /** Career best (team brackets, from the in-game statistics). */
  record: number | null;
  /** Highest rating we saw this season. */
  seasonHigh: number | null;
  rank: number | null;
};

const TEAM: Record<Game, ("2v2" | "3v3" | "5v5" | "rbg")[]> = {
  retail: ["2v2", "3v3", "rbg"],
  classic: ["2v2", "3v3", "5v5", "rbg"],
};

/**
 * Rating cards: the team brackets always (0 when not played, like the in-game PvP window),
 * then every Solo Shuffle and Blitz spec played this season.
 */
export function buildRatingCards(args: {
  game: Game;
  ratings: BracketRating[];
  careerHighs: CareerHighs;
  /** Our leaderboard rows this season, by board. */
  ranks: Map<string, { rank: number; rating: number; won: number; lost: number }>;
  seasonHighs: Map<string, number>;
  specIcons: Map<number, { icon: string | null; name: string }>;
  specIdForBoard: (board: string) => number | null;
}): RatingCard[] {
  const { game, ratings, careerHighs, ranks, seasonHighs, specIcons, specIdForBoard } = args;
  const byKey = new Map(ratings.map((r) => [r.key, r]));
  const cards: RatingCard[] = TEAM[game].map((bracket) => {
    const live = byKey.get(bracket);
    const board = ranks.get(bracket);
    return {
      key: bracket,
      label: BRACKET_SHORT[bracket] === "RBG" ? "Rated BG" : BRACKET_SHORT[bracket],
      icon: null,
      rating: live?.rating ?? board?.rating ?? 0,
      won: live?.won ?? board?.won ?? 0,
      lost: live?.lost ?? board?.lost ?? 0,
      record: careerHighs[bracket] ?? null,
      seasonHigh: seasonHighs.get(bracket) ?? null,
      rank: board?.rank ?? null,
    };
  });
  const solo = new Set<string>([...ratings.filter((r) => r.bracket === "shuffle" || r.bracket === "blitz").map((r) => r.key)]);
  for (const key of ranks.keys()) if (/^(shuffle|blitz)-(?!overall)/.test(key)) solo.add(key);
  const soloCards = [...solo].map((key) => {
    const live = byKey.get(key);
    const board = ranks.get(key);
    const specId = live?.specId ?? specIdForBoard(key);
    const spec = specId != null ? specIcons.get(specId) : undefined;
    const bracket = key.startsWith("shuffle") ? "shuffle" : "blitz";
    return {
      key,
      label: `${BRACKET_SHORT[bracket]} · ${live?.specName ?? spec?.name ?? ""}`,
      icon: spec?.icon ?? null,
      rating: live?.rating ?? board?.rating ?? null,
      won: live?.won ?? board?.won ?? 0,
      lost: live?.lost ?? board?.lost ?? 0,
      record: null,
      seasonHigh: seasonHighs.get(key) ?? null,
      rank: board?.rank ?? null,
    };
  });
  return [...cards, ...soloCards.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))];
}

export function Ratings({ cards }: { cards: RatingCard[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      {cards.map((card) => {
        const played = card.won + card.lost > 0;
        return (
          <li key={card.key} className="flex h-36 flex-col rounded-lg border border-line bg-raised/40 px-4 py-3">
            <div className="flex h-6 items-center gap-2">
              {card.icon && <GameIcon src={card.icon} alt="" size={20} />}
              <span className="truncate text-xs font-semibold uppercase tracking-wider text-fg-3" title={BRACKET_LABEL[card.key as keyof typeof BRACKET_LABEL]}>
                {card.label}
              </span>
            </div>
            <p className="tabular mt-1 text-3xl font-semibold" style={{ color: ratingColor(card.rating ?? 0) }}>
              {formatInt(card.rating ?? 0)}
            </p>
            <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-3 text-xs">
              <dt className="text-fg-4">Season</dt>
              <dd className="tabular truncate text-right text-fg-2">{played ? `${formatInt(card.won)}–${formatInt(card.lost)} · ${winRate(card.won, card.lost)}` : "Not played"}</dd>
              {card.record != null ? (
                <>
                  <dt className="text-fg-4">Record</dt>
                  <dd className="tabular text-right font-medium" style={{ color: ratingColor(card.record) }}>
                    {formatInt(card.record)}
                  </dd>
                </>
              ) : card.seasonHigh != null && card.seasonHigh > (card.rating ?? 0) ? (
                <>
                  <dt className="text-fg-4">Season high</dt>
                  <dd className="tabular text-right font-medium text-fg-2">{formatInt(card.seasonHigh)}</dd>
                </>
              ) : (
                <>
                  <dt className="text-fg-4">Rank</dt>
                  <dd className="tabular text-right text-fg-2">{card.rank != null ? `#${formatInt(card.rank)}` : "–"}</dd>
                </>
              )}
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
