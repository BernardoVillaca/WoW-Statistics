import Link from "next/link";

/** Character search: a plain GET form, so it works before any JavaScript loads. */
export function SearchBox() {
  return (
    <>
      <form action="/search" method="get" role="search" className="hidden md:block">
        <label htmlFor="site-search" className="sr-only">
          Search players
        </label>
        <input
          id="site-search"
          name="q"
          type="search"
          placeholder="Search players"
          autoComplete="off"
          minLength={2}
          maxLength={24}
          className="h-8 w-44 rounded-lg border border-line bg-surface px-3 text-sm text-fg placeholder:text-fg-4 focus:border-line-strong focus:outline-none lg:w-52"
        />
      </form>
      <Link
        href="/search"
        aria-label="Search players"
        className="inline-flex size-8 items-center justify-center rounded-lg border border-line bg-surface text-fg-3 hover:text-fg md:hidden"
      >
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <circle cx="9" cy="9" r="6" />
          <path d="m14 14 4 4" strokeLinecap="round" />
        </svg>
      </Link>
    </>
  );
}
