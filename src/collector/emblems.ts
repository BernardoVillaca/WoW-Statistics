import sharp from "sharp";
import type { Sql } from "@/lib/db";
import { hasIconFile, NAMED_ICON_BASE, putIconFile } from "@/lib/icons";
import { FACTION_ICON, RACE_ICON_FILES, type Faction } from "@/lib/wow";

/**
 * The faction emblems the site shows (red Horde emblem, blue Alliance lion, transparent
 * background), cut once out of WoW's own square icons and stored like any other icon:
 *  - ui_hordeicon: a black emblem on red, so "less red" means emblem;
 *  - ui_allianceicon: a gold lion on blue, so "more gold than blue" means emblem.
 */
const SOURCES: Record<Faction, { icon: string; color: [number, number, number]; alpha: (r: number, g: number, b: number) => number }> = {
  HORDE: { icon: "ui_hordeicon.jpg", color: [225, 45, 45], alpha: (r) => (125 - r) * 4.5 },
  ALLIANCE: { icon: "ui_allianceicon.jpg", color: [70, 140, 255], alpha: (r, g, b) => ((r + g) / 2 - b - 20) * 2.4 },
};
/** The source icons have a darker frame; nothing in it belongs to the emblem. */
const FRAME = 3;

export async function ensureFactionEmblems(sql: Sql): Promise<number> {
  let made = 0;
  for (const faction of Object.keys(SOURCES) as Faction[]) {
    const file = FACTION_ICON[faction];
    if (await hasIconFile(sql, file)) continue;
    const source = SOURCES[faction];
    const res = await fetch(NAMED_ICON_BASE + source.icon, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) continue;
    await putIconFile(sql, file, "image/png", await cutEmblem(Buffer.from(await res.arrayBuffer()), source.color, source.alpha));
    made++;
  }
  return made;
}

/** Named WoW icons the site uses directly (race portraits), downloaded once. */
export async function ensureNamedIcons(sql: Sql): Promise<number> {
  let added = 0;
  for (const file of RACE_ICON_FILES) {
    if (await hasIconFile(sql, file)) continue;
    const res = await fetch(NAMED_ICON_BASE + file, { signal: AbortSignal.timeout(15_000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) continue;
    await putIconFile(sql, file, type, Buffer.from(await res.arrayBuffer()));
    added++;
  }
  return added;
}

export async function cutEmblem(
  input: Buffer,
  color: [number, number, number],
  alpha: (r: number, g: number, b: number) => number,
): Promise<Buffer> {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * info.channels;
      const o = (y * info.width + x) * 4;
      const inFrame = x < FRAME || y < FRAME || x >= info.width - FRAME || y >= info.height - FRAME;
      const a = inFrame ? 0 : Math.max(0, Math.min(255, alpha(data[i]!, data[i + 1]!, data[i + 2]!)));
      out[o] = color[0];
      out[o + 1] = color[1];
      out[o + 2] = color[2];
      out[o + 3] = Math.round(a);
    }
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}
