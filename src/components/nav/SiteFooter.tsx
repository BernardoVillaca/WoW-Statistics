import Link from "next/link";
import { SITE_NAME } from "./SiteHeader";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="container-page flex flex-col gap-3 py-6 text-xs text-fg-4 sm:flex-row sm:items-center sm:justify-between">
        <p>
          {SITE_NAME} · PvP data from the Blizzard Battle.net API. Not affiliated with or endorsed by Blizzard Entertainment.
          World of Warcraft is a trademark of Blizzard Entertainment, Inc.
        </p>
        <Link href="/about" className="shrink-0 text-fg-3 hover:text-fg">
          About &amp; data status
        </Link>
      </div>
    </footer>
  );
}
