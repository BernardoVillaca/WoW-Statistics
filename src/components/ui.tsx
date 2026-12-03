import Link from "next/link";
import type { ReactNode } from "react";
import { signed } from "@/lib/format";
import { FACTION_ICON, FACTION_LABEL, type Faction } from "@/lib/wow";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("card", className)}>{children}</section>;
}

export function CardHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-fg-3">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 py-6 sm:flex-row sm:items-end sm:justify-between sm:py-8">
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">{eyebrow}</p>}
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-fg-3">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type TabItem = { href: string; label: ReactNode; active: boolean; count?: number | null };

/** Link tabs. Scrolls sideways on narrow screens instead of wrapping. */
export function Tabs({ items, label }: { items: TabItem[]; label: string }) {
  return (
    <nav aria-label={label} className="scroll-x -mx-1 mb-4">
      <ul className="flex min-w-max gap-1 px-1">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={cx(
                "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium whitespace-nowrap transition-colors",
                item.active
                  ? "border-line-strong bg-raised text-fg"
                  : "border-transparent text-fg-3 hover:bg-hover hover:text-fg",
              )}
            >
              {item.label}
              {item.count != null && <span className="tabular text-xs text-fg-4">{item.count.toLocaleString("en-US")}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <p className="text-sm font-medium text-fg-2">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-fg-4">{children}</div>}
    </div>
  );
}

export function StatTile({ label, value, hint }: { label: ReactNode; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="card px-4 py-3.5">
      <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-fg-4">{label}</p>
      <p className="tabular mt-1 text-2xl font-semibold text-fg">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-fg-3">{hint}</p>}
    </div>
  );
}

/** A 20px (default) square spec or class icon; an empty square of the same size when unknown. */
export function GameIcon({ src, alt, size = 20, className }: { src: string | null | undefined; alt: string; size?: number; className?: string }) {
  const box = { width: size, height: size };
  if (!src) return <span aria-hidden className={cx("inline-block shrink-0 rounded bg-raised", className)} style={box} />;
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={cx("shrink-0 rounded border border-black/40", className)}
      style={box}
    />
  );
}

/** The Alliance or Horde crest (WoW's own icon, served from our /icons). */
export function FactionIcon({ faction, size = 16, className }: { faction: Faction; size?: number; className?: string }) {
  return (
    <img
      src={`/icons/${FACTION_ICON[faction]}`}
      alt={FACTION_LABEL[faction]}
      title={FACTION_LABEL[faction]}
      width={size}
      height={size}
      decoding="async"
      className={cx("inline-block shrink-0", className)}
      style={{ width: size, height: size }}
    />
  );
}

/** The faction emblem on its own (the name is there for screen readers and on hover). */
export function FactionMark({ faction, size = 18 }: { faction: Faction | null; size?: number }) {
  if (!faction) return <span className="text-fg-4">–</span>;
  return (
    <span className="inline-flex items-center">
      <FactionIcon faction={faction} size={size} />
      <span className="sr-only">{FACTION_LABEL[faction]}</span>
    </span>
  );
}

export function Delta({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cx("tabular", value > 0 ? "text-up" : value < 0 ? "text-down" : "text-fg-4", className)}>{signed(value)}</span>
  );
}

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex h-6 items-center rounded-md border border-line bg-raised px-2 text-xs font-medium text-fg-2", className)}>
      {children}
    </span>
  );
}

export function ButtonLink({ href, children, variant = "secondary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" }) {
  return (
    <Link
      href={href}
      className={cx(
        "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors",
        variant === "primary"
          ? "bg-accent-strong text-white hover:bg-accent"
          : "border border-line-strong bg-raised text-fg hover:bg-hover",
      )}
    >
      {children}
    </Link>
  );
}
