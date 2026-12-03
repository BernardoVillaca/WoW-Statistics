"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cx } from "@/components/ui";

export const NAV = [
  { href: "/", label: "Overview" },
  { href: "/leaderboards", label: "Leaderboards" },
  { href: "/cutoffs", label: "Cutoffs" },
  { href: "/statistics", label: "Statistics" },
  { href: "/activity", label: "Activity" },
] as const;

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Section links that keep the chosen game and region. */
export function MainNav({ className }: { className?: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const keep = new URLSearchParams();
  for (const key of ["game", "region"]) {
    const value = params.get(key);
    if (value) keep.set(key, value);
  }
  const query = keep.toString();
  return <NavLinks className={className} pathname={pathname} query={query} />;
}

/** Same links without scope, for the server render before search params are known. */
export function MainNavFallback({ className }: { className?: string }) {
  return <NavLinks className={className} pathname="" query="" />;
}

function NavLinks({ className, pathname, query }: { className?: string; pathname: string; query: string }) {
  return (
    <ul className={cx("flex min-w-max items-center gap-0.5", className)}>
      {NAV.map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <li key={item.href}>
            <Link
              href={query ? `${item.href}?${query}` : item.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "inline-flex h-8 items-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                active ? "bg-raised text-fg" : "text-fg-3 hover:bg-hover hover:text-fg",
              )}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
