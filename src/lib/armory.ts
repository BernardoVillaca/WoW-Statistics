import type {
  CharacterEquipment,
  CharacterMedia,
  EquippedItem,
  CharacterSpecializations,
  CharacterStatistics,
  RawTalentNode,
  RawTalentTree,
  SelectedTalent,
} from "./blizzard";

/**
 * The character page's armory: talent tree layouts, gear, stats and talent loadouts, reduced
 * from Blizzard's responses to what the page draws. Pure functions; icons are attached later
 * (trees by the collector, gear and PvP talents at render time from the icon cache).
 */

// ── Talent trees ────────────────────────────────────────────────────────────────────────────

export type TalentEntry = { talentId: number; spellId: number | null; name: string; description: string | null; icon: string | null };
export type NodeType = "ACTIVE" | "PASSIVE" | "CHOICE";
export type TalentNode = { id: number; x: number; y: number; type: NodeType; maxRank: number; unlocks: number[]; entries: TalentEntry[] };
export type HeroTree = { id: number; name: string; nodes: TalentNode[] };
export type TreeLayout = {
  treeId: number;
  specId: number;
  classNodes: TalentNode[];
  specNodes: TalentNode[];
  heroTrees: HeroTree[];
};

function nodeType(raw: RawTalentNode): NodeType {
  const type = raw.node_type?.type;
  return type === "PASSIVE" || type === "CHOICE" ? type : "ACTIVE";
}

/** One node; null for nodes with nothing to show (the hidden hero-tree selection node). */
export function compactNode(raw: RawTalentNode): TalentNode | null {
  const ranks = raw.ranks ?? [];
  const choices = ranks.find((rank) => rank.choice_of_tooltips?.length)?.choice_of_tooltips ?? [];
  const tooltips = choices.length ? choices : ranks.map((rank) => rank.tooltip).filter((tip) => tip?.talent);
  const entries: TalentEntry[] = [];
  const seen = new Set<number>();
  // Multi-rank nodes repeat the same talent per rank: keep it once, with the last rank's text.
  for (const tip of choices.length ? tooltips : [...tooltips].reverse()) {
    const talentId = tip?.talent?.id;
    if (talentId == null || seen.has(talentId)) continue;
    seen.add(talentId);
    entries.push({
      talentId,
      spellId: tip?.spell_tooltip?.spell?.id ?? null,
      name: tip?.talent?.name ?? tip?.spell_tooltip?.spell?.name ?? "",
      description: tip?.spell_tooltip?.description?.trim() || null,
      icon: null,
    });
  }
  if (!entries.length || raw.raw_position_x == null || raw.raw_position_y == null) return null;
  return {
    id: raw.id,
    x: raw.raw_position_x,
    y: raw.raw_position_y,
    type: nodeType(raw),
    maxRank: Math.max(1, ranks.length),
    unlocks: [...new Set(raw.unlocks ?? [])],
    entries: choices.length ? entries : entries.reverse(),
  };
}

function compactNodes(raw: RawTalentNode[] | undefined): TalentNode[] {
  return (raw ?? []).map(compactNode).filter((node): node is TalentNode => node != null);
}

/**
 * Blizzard also lists every hero tree's nodes inside spec_talent_nodes (and the odd one in
 * class_talent_nodes); they belong only to their hero tree, or the spec panel would show the
 * hero trees a second time.
 */
export function compactTree(raw: RawTalentTree, specId: number): TreeLayout {
  const heroTrees = (raw.hero_talent_trees ?? []).map((tree) => ({ id: tree.id, name: tree.name ?? "", nodes: compactNodes(tree.hero_talent_nodes) }));
  const heroIds = new Set(heroTrees.flatMap((tree) => tree.nodes.map((node) => node.id)));
  const own = (nodes: TalentNode[]) => nodes.filter((node) => !heroIds.has(node.id));
  return {
    treeId: raw.id ?? 0,
    specId,
    classNodes: own(compactNodes(raw.class_talent_nodes)),
    specNodes: own(compactNodes(raw.spec_talent_nodes)),
    heroTrees,
  };
}

export function treeSpellIds(layout: TreeLayout): number[] {
  const ids = new Set<number>();
  const all = [...layout.classNodes, ...layout.specNodes, ...layout.heroTrees.flatMap((tree) => tree.nodes)];
  for (const node of all) for (const entry of node.entries) if (entry.spellId != null) ids.add(entry.spellId);
  return [...ids];
}

export function withTreeIcons(layout: TreeLayout, icons: Map<number, string | null>): TreeLayout {
  const fill = (nodes: TalentNode[]) =>
    nodes.map((node) => ({
      ...node,
      entries: node.entries.map((entry) => ({ ...entry, icon: entry.spellId != null ? icons.get(entry.spellId) ?? null : null })),
    }));
  return {
    ...layout,
    classNodes: fill(layout.classNodes),
    specNodes: fill(layout.specNodes),
    heroTrees: layout.heroTrees.map((tree) => ({ ...tree, nodes: fill(tree.nodes) })),
  };
}

/** "talent-tree/774/playable-specialization/254" from an index href; null if it isn't one. */
export function parseSpecTreeHref(href: string | undefined): { treeId: number; specId: number; path: string } | null {
  const match = /\/data\/wow\/talent-tree\/(\d+)\/playable-specialization\/(\d+)/.exec(href ?? "");
  if (!match) return null;
  return { treeId: Number(match[1]), specId: Number(match[2]), path: match[0] };
}

// ── Loadouts ────────────────────────────────────────────────────────────────────────────────

export type Selection = Record<string, { rank: number; talentId: number | null }>;
export type PvpTalentRef = { name: string; spellId: number | null; description: string | null; icon?: string | null };

export type SpecLoadout = {
  specId: number;
  specName: string;
  active: boolean;
  heroTreeId: number | null;
  heroTreeName: string | null;
  code: string | null;
  /** Picked nodes by node id (class, spec and hero trees together). */
  selected: Selection;
  pvpTalents: PvpTalentRef[];
  /** Classic: picked talents as a flat list (no trees). */
  talents: PvpTalentRef[];
};

function selection(lists: (SelectedTalent[] | undefined)[]): Selection {
  const out: Selection = {};
  for (const list of lists) {
    for (const pick of list ?? []) {
      out[String(pick.id)] = { rank: pick.rank ?? 1, talentId: pick.tooltip?.talent?.id ?? null };
    }
  }
  return out;
}

/** Every spec the character has set up, the active one first. */
export function extractLoadouts(raw: CharacterSpecializations | null): SpecLoadout[] {
  const activeId = raw?.active_specialization?.id;
  const out: SpecLoadout[] = [];
  for (const spec of raw?.specializations ?? []) {
    const loadout = spec.loadouts?.find((l) => l.is_active) ?? spec.loadouts?.[0];
    const pvpTalents = (spec.pvp_talent_slots ?? [])
      .slice()
      .sort((a, b) => (a.slot_number ?? 0) - (b.slot_number ?? 0))
      .map((slot) => ({
        name: slot.selected?.talent?.name ?? slot.selected?.spell_tooltip?.spell?.name ?? "",
        spellId: slot.selected?.spell_tooltip?.spell?.id ?? null,
        description: slot.selected?.spell_tooltip?.description?.trim() || null,
      }))
      .filter((talent) => talent.name);
    const talents = (spec.talents ?? [])
      .map((t) => ({
        name: t.talent?.name ?? t.spell_tooltip?.spell?.name ?? "",
        spellId: t.spell_tooltip?.spell?.id ?? null,
        description: t.spell_tooltip?.description?.trim() || null,
      }))
      .filter((talent) => talent.name);
    if (!loadout && !pvpTalents.length && !talents.length) continue;
    out.push({
      specId: spec.specialization.id,
      specName: spec.specialization.name ?? "",
      active: spec.specialization.id === activeId,
      heroTreeId: loadout?.selected_hero_talent_tree?.id ?? null,
      heroTreeName: loadout?.selected_hero_talent_tree?.name ?? null,
      code: loadout?.talent_loadout_code ?? null,
      selected: selection([loadout?.selected_class_talents, loadout?.selected_spec_talents, loadout?.selected_hero_talents]),
      pvpTalents,
      talents,
    });
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active));
}

// ── Gear ────────────────────────────────────────────────────────────────────────────────────

export type Gem = { itemId: number; name: string; effect: string | null; icon?: string | null };

/** What the item tooltip shows, kept from the snapshot (no lookups when the page is viewed). */
export type ItemTooltip = {
  binding: string | null;
  /** "Head · Leather" */
  type: string | null;
  armor: string | null;
  weapon: string[];
  /** Stat lines; "bonus" are the green secondary stats, "off" stats this spec doesn't use. */
  stats: { text: string; kind: "base" | "bonus" | "off" }[];
  effects: string[];
  set: { name: string; bonuses: { text: string; active: boolean }[] } | null;
};

export type GearItem = {
  slot: string;
  itemId: number;
  name: string;
  quality: string;
  level: number | null;
  enchant: string | null;
  embellishment: string | null;
  crafted: boolean;
  set: string | null;
  gems: Gem[];
  /** Blizzard's bonus IDs: among other things they carry the item's PvP item level. */
  bonus?: number[];
  icon?: string | null;
  tooltip?: ItemTooltip;
};

/**
 * "Enchanted: Enchant Helm - Empowered Blessing of Speed |A:Professions-...|a" ->
 * "Empowered Blessing of Speed". Strips WoW's inline texture/colour codes and the
 * "Enchant <Slot> - " prefix.
 */
export function cleanEnchant(text: string): string {
  return text
    .replace(/\|A:[^|]*\|a/g, "")
    .replace(/\|T[^|]*\|t/g, "")
    .replace(/\|c[0-9a-fA-F]{8}/g, "")
    .replace(/\|r/g, "")
    .replace(/^Enchanted:\s*/, "")
    .replace(/^Enchant [^-]+ - /, "")
    .replace(/\s+/g, " ")
    .trim();
}

function itemTooltip(item: EquippedItem): ItemTooltip {
  const type = [item.inventory_type?.name, item.is_subclass_hidden ? null : item.item_subclass?.name].filter(Boolean).join(" · ");
  return {
    binding: item.binding?.name ?? null,
    type: type || null,
    armor: item.armor?.display?.display_string ?? null,
    weapon: [item.weapon?.damage?.display_string, item.weapon?.attack_speed?.display_string, item.weapon?.dps?.display_string].filter(
      (line): line is string => Boolean(line),
    ),
    stats: (item.stats ?? [])
      .filter((stat) => stat.display?.display_string)
      .map((stat) => ({
        text: stat.display!.display_string!,
        kind: stat.is_negated ? ("off" as const) : stat.is_equip_bonus ? ("bonus" as const) : ("base" as const),
      })),
    effects: (item.spells ?? []).map((spell) => spell.description?.trim() ?? "").filter(Boolean),
    set: item.set?.display_string
      ? {
          name: item.set.display_string,
          bonuses: (item.set.effects ?? [])
            .filter((effect) => effect.display_string)
            .map((effect) => ({ text: `(${effect.required_count ?? "?"}) ${effect.display_string}`, active: Boolean(effect.is_active) })),
        }
      : null,
  };
}

export function extractGear(raw: CharacterEquipment | null): GearItem[] {
  return (raw?.equipped_items ?? []).map((item) => {
    const permanent = item.enchantments?.find((e) => e.enchantment_slot?.type === "PERMANENT") ?? item.enchantments?.[0];
    const embellished = /Embellished/i.test(item.limit_category ?? "");
    return {
      bonus: item.bonus_list ?? [],
      tooltip: itemTooltip(item),
      slot: item.slot.type,
      itemId: item.item.id,
      name: item.name ?? "",
      quality: item.quality?.type ?? "COMMON",
      level: item.level?.value ?? null,
      enchant: permanent?.display_string ? cleanEnchant(permanent.display_string) || null : null,
      embellishment: embellished ? item.spells?.[0]?.spell?.name ?? "Embellished" : null,
      crafted: Array.isArray(item.modified_crafting_stat) && item.modified_crafting_stat.length > 0,
      set: item.set?.item_set?.name ?? null,
      gems: (item.sockets ?? [])
        .filter((socket) => socket.item?.id != null)
        .map((socket) => ({ itemId: socket.item!.id, name: socket.item?.name ?? "", effect: socket.display_string ?? null })),
    };
  });
}

/** Same gem in several sockets counted once: [{gem, count}], most used first. */
export function gemSummary(gear: GearItem[]): { gem: Gem; count: number }[] {
  const counts = new Map<number, { gem: Gem; count: number }>();
  for (const item of gear) {
    for (const gem of item.gems) {
      const entry = counts.get(gem.itemId) ?? { gem, count: 0 };
      entry.count++;
      counts.set(gem.itemId, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

export function renderUrl(media: CharacterMedia | null): { render: string | null; avatar: string | null } {
  const asset = (key: string) => media?.assets?.find((a) => a.key === key)?.value ?? null;
  return { render: asset("main-raw") ?? asset("main"), avatar: asset("avatar") };
}

// ── Stats ───────────────────────────────────────────────────────────────────────────────────

export type RatedStat = { percent: number | null; rating: number | null };
export type CharacterStats = {
  health: number | null;
  power: number | null;
  powerType: string | null;
  primary: { name: string; value: number } | null;
  stamina: number | null;
  crit: RatedStat;
  haste: RatedStat;
  mastery: RatedStat;
  versatility: RatedStat;
  leech: RatedStat;
  speed: RatedStat;
};

function best(...stats: ({ value?: number; rating_normalized?: number } | undefined)[]): RatedStat {
  const present = stats.filter((s): s is { value?: number; rating_normalized?: number } => s != null);
  if (!present.length) return { percent: null, rating: null };
  const top = present.reduce((a, b) => ((b.value ?? 0) > (a.value ?? 0) ? b : a));
  return { percent: top.value ?? null, rating: top.rating_normalized ?? null };
}

export function extractStats(raw: CharacterStatistics | null): CharacterStats | null {
  if (!raw) return null;
  const primaries = [
    { name: "Strength", value: raw.strength?.effective ?? 0 },
    { name: "Agility", value: raw.agility?.effective ?? 0 },
    { name: "Intellect", value: raw.intellect?.effective ?? 0 },
  ];
  const primary = primaries.reduce((a, b) => (b.value > a.value ? b : a));
  return {
    health: raw.health ?? null,
    power: raw.power ?? null,
    powerType: raw.power_type?.name ?? null,
    primary: primary.value > 0 ? primary : null,
    stamina: raw.stamina?.effective ?? null,
    crit: best(raw.melee_crit, raw.spell_crit, raw.ranged_crit),
    haste: best(raw.melee_haste, raw.spell_haste, raw.ranged_haste),
    mastery: best(raw.mastery),
    versatility: { percent: raw.versatility_damage_done_bonus ?? null, rating: raw.versatility ?? null },
    leech: best(raw.lifesteal),
    speed: best(raw.speed),
  };
}
