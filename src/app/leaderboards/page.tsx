import { redirect } from "next/navigation";
import type { SearchParams } from "@/server/scope";

/** /leaderboards opens the 3v3 ladder, keeping game, region and season. */
export default async function LeaderboardsIndex({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (["game", "region", "season"].includes(key) && typeof value === "string") params.set(key, value);
  }
  const query = params.toString();
  redirect(query ? `/leaderboards/3v3?${query}` : "/leaderboards/3v3");
}
