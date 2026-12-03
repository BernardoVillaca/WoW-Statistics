import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BoardView } from "@/components/BoardView";
import { NoData } from "@/components/NoData";
import { BRACKET_LABEL, isBracket, isSoloBracket } from "@/lib/wow";
import { resolveScope, type SearchParams } from "@/server/scope";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ bracket: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { bracket } = await params;
  if (!isBracket(bracket)) return { title: "Leaderboard" };
  return { title: isSoloBracket(bracket) ? `${BRACKET_LABEL[bracket]} leaderboards` : `${BRACKET_LABEL[bracket]} leaderboard` };
}

/** Every leaderboard: /leaderboards/3v3, /shuffle, /2v2, /blitz, /rbg (and /5v5 on Classic). */
export default async function LeaderboardPage({ params, searchParams }: Props) {
  const { bracket } = await params;
  if (!isBracket(bracket)) notFound();
  const sp = await searchParams;
  const scope = await resolveScope(sp);
  if (!scope) return <NoData />;
  return <BoardView scope={scope} bracket={bracket} searchParams={sp} basePath={`/leaderboards/${bracket}`} />;
}
