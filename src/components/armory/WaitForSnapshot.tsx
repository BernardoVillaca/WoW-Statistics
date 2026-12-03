"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Shown when a character's first snapshot didn't arrive while the page was rendering (the
 * collector is busy or Blizzard is slow): asks our own API every few seconds and reloads the
 * page data once it's stored. Never talks to Blizzard.
 */
export function WaitForSnapshot({ game, region, id }: { game: string; region: string; id: number }) {
  const router = useRouter();
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try {
        const res = await fetch(`/api/snapshot?game=${game}&region=${region}&id=${id}`, { cache: "no-store" });
        const body = (await res.json()) as { ready?: boolean };
        if (body.ready) {
          router.refresh();
          return;
        }
      } catch {
        // Try again on the next tick.
      }
      timer = setTimeout(tick, 3000);
    };
    let timer = setTimeout(tick, 3000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [game, region, id, router]);
  return null;
}
