"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";
import { ILVL_COOKIE } from "@/lib/pvp";

export type IlvlMode = "pvp" | "pve";

const ModeContext = createContext<{ mode: IlvlMode; setMode: (mode: IlvlMode) => void } | null>(null);

/**
 * Whether item levels show as in rated PvP (every item scaled to the season's PvP item level)
 * or as equipped. Wraps the page in data-ilvl="pvp|pve"; the numbers themselves are rendered
 * on the server in both forms (IlvlValue) and CSS shows one, so switching moves nothing. The
 * choice is kept in a cookie so the next page renders in the same mode.
 */
export function IlvlProvider({ initial, children }: { initial: IlvlMode; children: ReactNode }) {
  const [mode, setModeState] = useState<IlvlMode>(initial);
  const setMode = (next: IlvlMode) => {
    setModeState(next);
    document.cookie = `${ILVL_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <ModeContext.Provider value={{ mode, setMode }}>
      <div data-ilvl={mode} className="group/ilvl">
        {children}
      </div>
    </ModeContext.Provider>
  );
}

/** "Item level  [344 PvP] [291 PvE]": the badge is the switch. Without a PvP level, just the number. */
export function ItemLevelToggle({ pve, pvp }: { pve: number; pvp: number | null }) {
  const context = useContext(ModeContext);
  const mode = context?.mode ?? "pvp";
  return (
    <div className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-raised p-1">
      <span className="hidden px-2 text-[11px] font-semibold uppercase tracking-wider text-fg-4 sm:inline">Item level</span>
      {pvp == null ? (
        <span className="tabular px-2 text-lg font-semibold text-gold">{pve}</span>
      ) : (
        <div role="group" aria-label="Item level shown" className="flex h-full">
          {(
            [
              { value: "pvp", level: pvp, label: "PvP" },
              { value: "pve", level: pve, label: "PvE" },
            ] as const
          ).map((option) => {
            const active = mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => context?.setMode(option.value)}
                title={option.value === "pvp" ? "As in rated PvP: every item scaled to the season's PvP item level" : "As equipped"}
                className={cx(
                  "inline-flex h-full items-center gap-1 rounded-md px-2 transition-colors sm:gap-1.5 sm:px-2.5",
                  active ? "bg-bg text-gold" : "text-fg-4 hover:text-fg-2",
                )}
              >
                <span className="tabular text-sm font-semibold sm:text-base">{option.level}</span>
                <span className="text-[10px] font-semibold uppercase tracking-wider">{option.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
