import Link from "next/link";
import { characterHref } from "@/lib/urls";
import { classColor, raceIconFile, type Game, type Region } from "@/lib/wow";
import type { PlayerRef } from "@/server/queries";
import { GameIcon } from "./ui";

/** Race and spec icons, class-coloured name linking to the profile, realm underneath. One fixed height. */
export function PlayerName({
  player,
  game,
  region,
  showRealm = true,
}: {
  player: PlayerRef;
  game: Game;
  region: Region;
  showRealm?: boolean;
}) {
  const spec = player.specName && player.className ? `${player.specName} ${player.className}` : player.className ?? "Class not loaded yet";
  const race = raceIconFile(player.race, player.gender);
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex shrink-0 items-center gap-1">
        {/* Same size whether or not the race is known yet, so rows never shift. */}
        {race ? (
          <img src={`/icons/${race}`} alt={player.race ?? ""} title={player.race ?? undefined} width={24} height={24} loading="lazy" decoding="async" className="size-6 rounded-full border border-black/40" />
        ) : (
          <span aria-hidden className="size-6 rounded-full bg-raised" />
        )}
        <GameIcon src={player.specIcon} alt={spec} size={24} />
      </span>
      <div className="min-w-0 leading-tight">
        <Link
          href={characterHref(game, region, player.realmSlug, player.name)}
          className="block truncate text-sm font-medium hover:underline"
          style={{ color: classColor(player.classId) }}
          title={spec}
        >
          {player.name}
        </Link>
        {showRealm && <span className="block truncate text-xs text-fg-4">{player.realmName ?? player.realmSlug}</span>}
      </div>
    </div>
  );
}
