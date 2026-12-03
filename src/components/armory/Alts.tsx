import { formatInt } from "@/lib/format";
import { titleCutoff, type CutoffLine } from "@/lib/pvp";
import { BRACKET_SHORT, LEADERBOARD_ORDER, isSoloBracket, type Bracket, type Game, type Region } from "@/lib/wow";
import type { AltRow, SpecRow } from "@/server/queries";
import { PlayerName } from "../PlayerName";
import { cx, FactionMark, GameIcon } from "../ui";

/** Shown before "Show N more": the account's best characters. */
const FIRST = 10;

/**
 * The other characters on this Battle.net account with their best rating per bracket this
 * season (gold: at or above the bracket's top-title cutoff). Best first; the rest fold away.
 */
export function Alts({
  alts,
  game,
  region,
  brackets,
  cutoffs,
  specs,
  titleLabel,
}: {
  alts: AltRow[];
  game: Game;
  region: Region;
  /** Brackets with a ladder this season. */
  brackets: Bracket[];
  cutoffs: CutoffLine[];
  specs: SpecRow[];
  titleLabel: string;
}) {
  const columns = LEADERBOARD_ORDER.filter((b) => brackets.includes(b));
  const specById = new Map(specs.map((s) => [s.id, s]));
  const head = (
    <thead>
      <tr className="border-b border-line text-left text-xs font-medium uppercase tracking-wider text-fg-4">
        <th scope="col" className="py-2.5 pl-4 pr-3 font-medium sm:pl-5">
          Character
        </th>
        <th scope="col" className="w-8 py-2.5 pr-3 font-medium">
          <span className="sr-only">Faction</span>
        </th>
        {columns.map((b) => (
          <th key={b} scope="col" className="w-20 py-2.5 pr-4 text-right font-medium last:pr-4 sm:last:pr-5">
            {BRACKET_SHORT[b]}
          </th>
        ))}
      </tr>
    </thead>
  );
  const row = (alt: AltRow, i: number) => (
    <tr
      key={alt.characterId}
      className={cx(
        "h-14 border-b border-line/70 last:border-0 hover:bg-hover/50",
        // Past the first rows: folded until "Show more" is ticked.
        i >= FIRST && "hidden group-has-[input:checked]/alts:table-row",
      )}
    >
      <td className="max-w-0 py-2 pl-4 pr-3 sm:pl-5">
        <PlayerName player={alt} game={game} region={region} />
      </td>
      <td className="py-2 pr-3">
        <FactionMark faction={alt.faction} />
      </td>
      {columns.map((bracket) => {
        const best = alt.ratings.find((r) => r.bracket === bracket);
        if (!best) {
          return (
            <td key={bracket} className="py-2 pr-4 text-right text-fg-4 last:pr-4 sm:last:pr-5">
              –
            </td>
          );
        }
        const line = titleCutoff(cutoffs, bracket, best.specId, best.faction);
        const titled = line != null && best.rating >= line;
        const spec = isSoloBracket(bracket) && best.specId != null ? specById.get(best.specId) : undefined;
        return (
          <td key={bracket} className="py-2 pr-4 text-right last:pr-4 sm:last:pr-5">
            <span className="inline-flex items-center justify-end gap-1.5" title={titled ? titleLabel : undefined}>
              {spec && <GameIcon src={spec.iconUrl} alt={spec.name} size={16} />}
              <span className={cx("tabular font-semibold", titled ? "text-gold" : "text-fg")}>{formatInt(best.rating)}</span>
            </span>
          </td>
        );
      })}
    </tr>
  );

  const more = alts.length - FIRST;
  return (
    <div className="group/alts">
      <div className="scroll-x">
        <table className="w-full min-w-[34rem] border-collapse text-sm">
          {head}
          <tbody>{alts.map(row)}</tbody>
        </table>
      </div>
      {more > 0 && (
        <label className="flex h-11 cursor-pointer items-center justify-center text-sm font-medium text-fg-3 hover:text-fg has-[:focus-visible]:text-fg group-has-[input:checked]/alts:border-t group-has-[input:checked]/alts:border-line">
          <input type="checkbox" className="sr-only" />
          <span className="group-has-[input:checked]/alts:hidden">Show {formatInt(more)} more</span>
          <span className="hidden group-has-[input:checked]/alts:inline">Show fewer</span>
        </label>
      )}
    </div>
  );
}
