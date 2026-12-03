import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MythicView } from "@/components/MythicView";
import { NoData } from "@/components/NoData";
import { param } from "@/lib/urls";
import { resolveScope, type SearchParams } from "@/server/scope";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mythic+ leaderboard" };

/** /leaderboards/mplus: the Mythic+ ladder of the region (Retail only). */
export default async function MythicPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  // Classic has no Mythic+: switching game here lands on Classic's leaderboards.
  if (param(sp.game) === "classic") {
    const region = param(sp.region);
    redirect(`/leaderboards?game=classic${region ? `&region=${encodeURIComponent(region)}` : ""}`);
  }
  const scope = await resolveScope(sp);
  if (!scope) return <NoData />;
  return <MythicView scope={scope} searchParams={sp} />;
}
