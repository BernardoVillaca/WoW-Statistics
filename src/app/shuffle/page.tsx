import { redirect } from "next/navigation";
import type { SearchParams } from "@/server/scope";

/** Old address: Shuffle now lives with the other brackets under /leaderboards. */
export default async function SoloShufflePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(key, value);
  const query = params.toString();
  redirect(query ? `/leaderboards/shuffle?${query}` : "/leaderboards/shuffle");
}
