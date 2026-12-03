import Link from "next/link";
import { Suspense } from "react";
import { MainNav, MainNavFallback } from "./MainNav";
import { ScopeSwitch, ScopeSwitchSpacer } from "./ScopeSwitch";
import { SearchBox } from "./SearchBox";

export const SITE_NAME = "Innate Gaming";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg">
      <div className="container-page flex h-14 items-center gap-3">
        <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold tracking-tight text-fg">
          <img src="/Icon.png" alt="" width={24} height={24} className="size-6 rounded" />
          <span className="hidden sm:inline">{SITE_NAME}</span>
        </Link>
        <nav aria-label="Sections" className="hidden min-w-0 lg:block">
          <Suspense fallback={<MainNavFallback />}>
            <MainNav />
          </Suspense>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Suspense fallback={<ScopeSwitchSpacer />}>
            <ScopeSwitch />
          </Suspense>
          <SearchBox />
        </div>
      </div>
      {/* Phones and tablets: the sections in a sideways-scrolling row. */}
      <nav aria-label="Sections" className="scroll-x border-t border-line lg:hidden">
        <div className="container-page py-1.5">
          <Suspense fallback={<MainNavFallback />}>
            <MainNav />
          </Suspense>
        </div>
      </nav>
    </header>
  );
}
