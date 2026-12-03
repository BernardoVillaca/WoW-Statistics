import { gemSummary, type GearItem } from "@/lib/armory";
import { itemPvpLevel, type PvpMarkers } from "@/lib/pvp";
import { IlvlOther, IlvlValue } from "./IlvlValue";
import { cx } from "@/components/ui";

const LEFT = ["HEAD", "NECK", "SHOULDER", "BACK", "CHEST", "SHIRT", "TABARD", "WRIST"];
const RIGHT = ["HANDS", "WAIST", "LEGS", "FEET", "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2"];
const WEAPONS = ["MAIN_HAND", "OFF_HAND"];

const SLOT_LABEL: Record<string, string> = {
  HEAD: "Head",
  NECK: "Neck",
  SHOULDER: "Shoulders",
  BACK: "Back",
  CHEST: "Chest",
  SHIRT: "Shirt",
  TABARD: "Tabard",
  WRIST: "Wrists",
  HANDS: "Hands",
  WAIST: "Waist",
  LEGS: "Legs",
  FEET: "Feet",
  FINGER_1: "Ring",
  FINGER_2: "Ring",
  TRINKET_1: "Trinket",
  TRINKET_2: "Trinket",
  MAIN_HAND: "Main hand",
  OFF_HAND: "Off hand",
};

/** Item quality colours, lifted slightly where the in-game value is too dark on this background. */
const QUALITY_COLOR: Record<string, string> = {
  POOR: "#9d9d9d",
  COMMON: "#e9ecf2",
  UNCOMMON: "#1eff00",
  RARE: "#3d9bff",
  EPIC: "#b768ff",
  LEGENDARY: "#ff8000",
  ARTIFACT: "#e6cc80",
  HEIRLOOM: "#00ccff",
};

export function qualityColor(quality: string): string {
  return QUALITY_COLOR[quality] ?? QUALITY_COLOR.COMMON!;
}

/**
 * Equipped gear around the character model, like the in-game character sheet. On narrow
 * screens the model is dropped and the slots become one list. Hover or tap an item for its
 * tooltip; everything comes from the stored snapshot.
 */
export function Gear({ gear, render, alt, markers }: { gear: GearItem[]; render: string | null; alt: string; markers: PvpMarkers | null }) {
  const bySlot = new Map(gear.map((item) => [item.slot, item]));
  const gems = gemSummary(gear);
  return (
    <div>
      <div className="grid grid-cols-1 gap-x-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,19rem)_minmax(0,1fr)]">
        <ul className="flex flex-col">
          {LEFT.map((slot) => (
            <Slot key={slot} slot={slot} item={bySlot.get(slot)} align="left" markers={markers} />
          ))}
        </ul>
        <div className="relative hidden lg:block">
          {render ? (
            <img src={render} alt={alt} className="absolute inset-0 h-full w-full object-contain object-bottom" />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-fg-4">No character model</div>
          )}
        </div>
        <ul className="flex flex-col">
          {RIGHT.map((slot) => (
            <Slot key={slot} slot={slot} item={bySlot.get(slot)} align="right" markers={markers} />
          ))}
        </ul>
      </div>
      <ul className="grid grid-cols-1 border-t border-line/60 lg:mx-auto lg:max-w-2xl lg:grid-cols-2 lg:gap-x-4 lg:border-0">
        {WEAPONS.map((slot, i) => (
          <Slot key={slot} slot={slot} item={bySlot.get(slot)} align={i === 0 ? "right" : "left"} markers={markers} />
        ))}
      </ul>
      {gems.length > 0 && (
        <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {gems.map(({ gem, count }) => (
            <li key={gem.itemId} className="flex items-center gap-3 rounded-lg border border-line bg-raised/40 px-3 py-2">
              <span className="relative shrink-0">
                <ItemImage src={gem.icon} size={32} />
                <span className="tabular absolute -right-1.5 -bottom-1.5 rounded bg-bg px-1 text-[10px] font-semibold text-fg">{count}×</span>
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm text-fg">{gem.name}</span>
                {gem.effect && <span className="block truncate text-xs text-up">{gem.effect}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Slot({ slot, item, align, markers }: { slot: string; item: GearItem | undefined; align: "left" | "right"; markers: PvpMarkers | null }) {
  // Mirrored on wide screens only: the right-hand column reads towards the model.
  const mirror = align === "right" ? "lg:flex-row-reverse lg:text-right" : "";
  if (!item) {
    return (
      <li className={cx("flex h-16 items-center gap-3 border-b border-line/40 last:border-0 lg:border-0", mirror)}>
        <span className="size-11 shrink-0 rounded-md border border-dashed border-line-strong bg-bg/40" aria-hidden />
        <span className="text-xs text-fg-4">{SLOT_LABEL[slot] ?? slot} · empty</span>
      </li>
    );
  }
  const color = qualityColor(item.quality);
  const tag = item.set ? "Set" : item.crafted ? "Craft" : null;
  // The item's own PvP level from its bonus IDs (344 conquest, 331 honor...); PvE gear has none.
  const pvp = itemPvpLevel(item, markers);
  const second = item.embellishment ?? item.enchant;
  return (
    <li
      tabIndex={0}
      className={cx("group relative flex h-16 items-center gap-3 border-b border-line/40 outline-none last:border-0 lg:border-0", mirror)}
    >
      <span className="relative shrink-0">
        <ItemImage src={item.icon} size={44} border={color} />
        {tag && (
          <span className="absolute inset-x-0.5 bottom-0.5 rounded-sm bg-black/80 text-center text-[8px] font-bold uppercase leading-[11px] tracking-wide text-fg">
            {tag}
          </span>
        )}
      </span>
      {item.gems.length > 0 && (
        <span className="flex shrink-0 flex-col gap-0.5">
          {item.gems.slice(0, 3).map((gem, i) => (
            <ItemImage key={`${gem.itemId}-${i}`} src={gem.icon} size={16} />
          ))}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium" style={{ color }}>
          <span className="tabular mr-1.5 text-gold">
            <IlvlValue pve={item.level} pvp={pvp} />
          </span>
          {item.name}
        </span>
        <span className={cx("block truncate text-xs", item.embellishment ? "text-[#ff9a3d]" : "text-up")}>
          {second ? (item.embellishment ? `Embellishment: ${second}` : second) : <span className="text-fg-4">{SLOT_LABEL[item.slot] ?? item.slot}</span>}
        </span>
      </span>
      <ItemTooltip item={item} color={color} align={align} pvp={pvp} />
    </li>
  );
}

function ItemTooltip({ item, color, align, pvp }: { item: GearItem; color: string; align: "left" | "right"; pvp: number | null }) {
  const tip = item.tooltip;
  return (
    <div
      role="tooltip"
      className={cx(
        "pointer-events-none absolute top-full z-30 mt-1 hidden w-80 max-w-[90vw] rounded-lg border border-line-strong bg-bg p-3 text-left text-xs leading-5 shadow-xl shadow-black/60 group-hover:block group-focus:block",
        align === "right" ? "left-0 lg:right-0 lg:left-auto" : "left-0",
      )}
    >
      <p className="text-sm font-semibold" style={{ color }}>
        {item.name}
      </p>
      {item.level != null && (
        <p className="text-gold">
          Item Level <IlvlValue pve={item.level} pvp={pvp} />
          {pvp != null && (
            <span className="ml-1.5 text-fg-4">
              (<IlvlOther pve={item.level} pvp={pvp} />)
            </span>
          )}
        </p>
      )}
      {tip?.binding && <p className="text-fg-2">{tip.binding}</p>}
      {tip?.type && <p className="text-fg-2">{tip.type}</p>}
      {tip?.weapon.map((line) => (
        <p key={line} className="text-fg-2">
          {line}
        </p>
      ))}
      {tip?.armor && <p className="text-fg-2">{tip.armor}</p>}
      {tip?.stats.map((stat) => (
        <p key={stat.text} className={stat.kind === "bonus" ? "text-up" : stat.kind === "off" ? "text-fg-4" : "text-fg"}>
          {stat.text}
        </p>
      ))}
      {item.enchant && <p className="text-up">Enchanted: {item.enchant}</p>}
      {item.gems.map((gem, i) => (
        <p key={`${gem.itemId}-${i}`} className="text-fg">
          {gem.effect ?? gem.name}
        </p>
      ))}
      {tip?.effects.map((effect) => (
        <p key={effect} className="mt-1 text-up">
          {effect}
        </p>
      ))}
      {tip?.set && (
        <div className="mt-2">
          <p className="text-gold">{tip.set.name}</p>
          {tip.set.bonuses.map((bonus) => (
            <p key={bonus.text} className={bonus.active ? "text-up" : "text-fg-4"}>
              {bonus.text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function ItemImage({ src, size, border }: { src: string | null | undefined; size: number; border?: string }) {
  const style = { width: size, height: size, borderColor: border ?? "rgba(0,0,0,0.5)" };
  return src ? (
    <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" className="block rounded-md border-2 bg-raised" style={style} />
  ) : (
    <span className="block rounded-md border-2 bg-raised" style={style} aria-hidden />
  );
}
