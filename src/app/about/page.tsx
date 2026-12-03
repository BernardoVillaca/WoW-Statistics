import type { Metadata } from "next";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { formatInt, percent, timeAgo } from "@/lib/format";
import { GAME_LABEL, GAMES, REGION_LABEL, REGIONS } from "@/lib/wow";
import { collectorStatus, getSeasons, profileCoverage } from "@/server/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "About and data status" };

const JOB_LABEL: Record<string, string> = {
  boards: "Leaderboards",
  profiles: "Player profiles",
  cutoffs: "Title cutoffs",
  seasons: "Seasons",
  "game-data": "Classes, specs and realms",
  "past-seasons": "Past seasons",
  cleanup: "Cleanup",
};

export default async function AboutPage() {
  const jobs = await collectorStatus();
  const coverage = await Promise.all(
    GAMES.flatMap((game) =>
      REGIONS.map(async (region) => {
        const current = (await getSeasons(game)).find((s) => s.isCurrent);
        const counts = current ? await profileCoverage(game, region, current.id) : { players: 0, known: 0 };
        return { game, region, ...counts };
      }),
    ),
  );

  return (
    <main className="container-page">
      <PageHeader
        title="About Innate Gaming"
        description="A World of Warcraft PvP statistics site. It started years ago as a project for learning to code and has been rebuilt from the ground up."
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Where the data comes from" />
          <div className="space-y-3 px-4 py-4 text-sm leading-6 text-fg-2 sm:px-5">
            <p>
              Everything here comes from Blizzard&apos;s Battle.net API. A collector reads every rated leaderboard for Retail and
              Classic in the US and EU every 10 minutes: 3v3, 2v2, rated battlegrounds, and every Solo Shuffle and Blitz spec
              ladder.
            </p>
            <p>
              Activity is worked out by comparing two refreshes: when a player&apos;s games-played count goes up, they played.
              Blizzard only publishes about the top 5,000 of each ladder, so players below that aren&apos;t visible.
            </p>
            <p>
              Class and spec for team brackets come from each player&apos;s profile, which is read in the background; a new
              player can show without a class for a little while.
            </p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Data status" />
          <ul className="divide-y divide-line/70">
            {jobs.map((job) => (
              <li key={job.job} className="px-4 py-3 sm:px-5">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium text-fg">{JOB_LABEL[job.job] ?? job.job}</span>
                  <span className={job.lastError ? "text-down" : "text-fg-3"}>{job.lastError ? "last run failed" : timeAgo(job.lastOkAt)}</span>
                </div>
                {job.lastSummary && <p className="mt-0.5 line-clamp-2 text-xs text-fg-4">{job.lastSummary}</p>}
              </li>
            ))}
            {coverage
              .filter((row) => row.players > 0)
              .map((row) => (
                <li key={`${row.game}-${row.region}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-5">
                  <span className="text-fg-2">
                    Classes known · {GAME_LABEL[row.game]} {REGION_LABEL[row.region]}
                  </span>
                  <span className="tabular text-fg-3">
                    {formatInt(row.known)} / {formatInt(row.players)} ({percent(row.known, row.players, 0)})
                  </span>
                </li>
              ))}
          </ul>
        </Card>
      </div>
    </main>
  );
}
