import { formatDate, formatInt } from "@/lib/format";
import { keyLabel } from "@/lib/mplus";
import type { CharacterMythic } from "@/server/queries";

function clock(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Best timed run per dungeon this season, best first. */
export function MythicRuns({ mythic }: { mythic: CharacterMythic }) {
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[26rem] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium uppercase tracking-wider text-fg-4">
            <th scope="col" className="py-2.5 pl-4 pr-3 font-medium sm:pl-5">
              Dungeon
            </th>
            <th scope="col" className="w-16 py-2.5 pr-3 text-right font-medium">
              Key
            </th>
            <th scope="col" className="hidden w-20 py-2.5 pr-3 text-right font-medium sm:table-cell">
              Time
            </th>
            <th scope="col" className="hidden w-28 py-2.5 pr-3 text-right font-medium sm:table-cell">
              Date
            </th>
            <th scope="col" className="w-20 py-2.5 pr-4 text-right font-medium sm:pr-5">
              Score
            </th>
          </tr>
        </thead>
        <tbody>
          {mythic.bests.map((run) => (
            <tr key={run.dungeon} className="h-11 border-b border-line/70 last:border-0">
              <td className="max-w-0 truncate py-1.5 pl-4 pr-3 text-fg-2 sm:pl-5">{run.name}</td>
              <td className="tabular py-1.5 pr-3 text-right font-semibold text-fg">{keyLabel(run.keystoneLevel)}</td>
              <td className="tabular hidden py-1.5 pr-3 text-right text-fg-3 sm:table-cell">{clock(run.durationMs)}</td>
              <td className="tabular hidden py-1.5 pr-3 text-right text-fg-4 sm:table-cell">{formatDate(run.completedAt)}</td>
              <td className="tabular py-1.5 pr-4 text-right text-fg sm:pr-5">{run.score.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
