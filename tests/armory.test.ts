import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cleanEnchant,
  compactNode,
  compactTree,
  extractGear,
  extractLoadouts,
  extractStats,
  gemSummary,
  parseSpecTreeHref,
  treeSpellIds,
  withTreeIcons,
} from "../src/lib/armory";
import type { RawTalentNode } from "../src/lib/blizzard";

// Shapes copied from real Battle.net responses (Meepsweep, Mistweaver, Dec 2026), trimmed.
const ACTIVE: RawTalentNode = {
  id: 101143,
  unlocks: [101147, 101144, 101147],
  node_type: { type: "ACTIVE" },
  ranks: [{ rank: 1, tooltip: { talent: { id: 129771, name: "Soothing Mist" }, spell_tooltip: { spell: { id: 115175, name: "Soothing Mist" }, description: "Heals." } } }],
  raw_position_x: 3000,
  raw_position_y: 1502,
};
const CHOICE: RawTalentNode = {
  id: 101236,
  node_type: { type: "CHOICE" },
  ranks: [
    {
      rank: 1,
      choice_of_tooltips: [
        { talent: { id: 129886, name: "Temple Training" }, spell_tooltip: { spell: { id: 442743 }, description: null } },
        { talent: { id: 129885, name: "Xuen's Guidance" }, spell_tooltip: { spell: { id: 442687 }, description: "Refunds a charge." } },
      ],
    },
  ],
  raw_position_x: 7400,
  raw_position_y: 1900,
};
const MULTI_RANK: RawTalentNode = {
  id: 5,
  node_type: { type: "PASSIVE" },
  ranks: [
    { rank: 1, tooltip: { talent: { id: 9, name: "Calm" }, spell_tooltip: { spell: { id: 90 }, description: "5% less." } } },
    { rank: 2, tooltip: { talent: { id: 9, name: "Calm" }, spell_tooltip: { spell: { id: 90 }, description: "10% less." } } },
  ],
  raw_position_x: 3600,
  raw_position_y: 2100,
};
const SELECTION_NODE: RawTalentNode = { id: 101231, node_type: { type: "CHOICE" }, ranks: [{ rank: 1 }], raw_position_x: 7800, raw_position_y: 599 };

describe("talent tree layout", () => {
  it("keeps active, choice and multi-rank nodes", () => {
    const active = compactNode(ACTIVE)!;
    assert.equal(active.type, "ACTIVE");
    assert.deepEqual(active.unlocks, [101147, 101144]);
    assert.deepEqual(active.entries, [{ talentId: 129771, spellId: 115175, name: "Soothing Mist", description: "Heals.", icon: null }]);

    const choice = compactNode(CHOICE)!;
    assert.equal(choice.type, "CHOICE");
    assert.deepEqual(
      choice.entries.map((e) => e.name),
      ["Temple Training", "Xuen's Guidance"],
    );
    assert.equal(choice.entries[0]?.description, null);

    const multi = compactNode(MULTI_RANK)!;
    assert.equal(multi.maxRank, 2);
    assert.equal(multi.entries.length, 1);
    assert.equal(multi.entries[0]?.description, "10% less.", "the max rank's text");
  });

  it("drops nodes with nothing to show (the hero-tree selection node)", () => {
    assert.equal(compactNode(SELECTION_NODE), null);
  });

  it("builds a tree, keeps hero nodes out of the spec panel, lists spells and fills icons", () => {
    const layout = compactTree(
      {
        id: 1000,
        class_talent_nodes: [ACTIVE, SELECTION_NODE],
        // Blizzard repeats hero nodes here.
        spec_talent_nodes: [CHOICE, MULTI_RANK],
        hero_talent_trees: [{ id: 66, name: "Master of Harmony", hero_talent_nodes: [MULTI_RANK] }],
      },
      270,
    );
    assert.equal(layout.classNodes.length, 1);
    assert.deepEqual(
      layout.specNodes.map((n) => n.id),
      [101236],
    );
    assert.deepEqual(
      layout.heroTrees[0]?.nodes.map((n) => n.id),
      [5],
    );
    assert.equal(layout.heroTrees[0]?.name, "Master of Harmony");
    assert.deepEqual(treeSpellIds(layout).sort((a, b) => a - b), [90, 115175, 442687, 442743]);
    const filled = withTreeIcons(layout, new Map([[115175, "sm.jpg"]]));
    assert.equal(filled.classNodes[0]?.entries[0]?.icon, "sm.jpg");
    assert.equal(filled.specNodes[0]?.entries[0]?.icon, null);
  });

  it("parses spec tree links from the index", () => {
    assert.deepEqual(parseSpecTreeHref("https://us.api.blizzard.com/data/wow/talent-tree/774/playable-specialization/254?namespace=static-us"), {
      treeId: 774,
      specId: 254,
      path: "/data/wow/talent-tree/774/playable-specialization/254",
    });
    assert.equal(parseSpecTreeHref("https://us.api.blizzard.com/data/wow/talent-tree/774"), null);
    assert.equal(parseSpecTreeHref(undefined), null);
  });
});

describe("loadouts", () => {
  it("maps picked nodes by node id, keeps the chosen option, active spec first", () => {
    const loadouts = extractLoadouts({
      active_specialization: { id: 270, name: "Mistweaver" },
      specializations: [
        { specialization: { id: 269, name: "Windwalker" }, loadouts: [{ is_active: true, talent_loadout_code: "WW" }] },
        {
          specialization: { id: 270, name: "Mistweaver" },
          pvp_talent_slots: [
            { slot_number: 3, selected: { talent: { id: 2, name: "Peaceweaver" }, spell_tooltip: { spell: { id: 353313 }, description: "Restoral." } } },
            { slot_number: 2, selected: { talent: { id: 1, name: "Eminence" }, spell_tooltip: { spell: { id: 353584 } } } },
          ],
          loadouts: [
            { is_active: false, talent_loadout_code: "OLD" },
            {
              is_active: true,
              talent_loadout_code: "MW",
              selected_class_talents: [{ id: 101143, rank: 1, tooltip: { talent: { id: 129771 } } }, { id: 101231, rank: 1 }],
              selected_spec_talents: [{ id: 101236, rank: 1, tooltip: { talent: { id: 129885 } } }],
              selected_hero_talents: [{ id: 101223, rank: 2 }],
              selected_hero_talent_tree: { id: 66, name: "Master of Harmony" },
            },
          ],
        },
      ],
    });
    assert.deepEqual(
      loadouts.map((l) => [l.specName, l.active, l.code]),
      [
        ["Mistweaver", true, "MW"],
        ["Windwalker", false, "WW"],
      ],
    );
    const mw = loadouts[0]!;
    assert.equal(mw.heroTreeId, 66);
    assert.deepEqual(mw.selected["101236"], { rank: 1, talentId: 129885 });
    assert.deepEqual(mw.selected["101231"], { rank: 1, talentId: null });
    assert.equal(mw.selected["101223"]?.rank, 2);
    assert.deepEqual(
      mw.pvpTalents.map((t) => t.name),
      ["Eminence", "Peaceweaver"],
    );
  });

  it("reads Classic's flat talent lists", () => {
    const [spec] = extractLoadouts({
      specializations: [{ specialization: { id: 261, name: "Subtlety" }, talents: [{ talent: { id: 1, name: "Elusiveness" }, spell_tooltip: { spell: { id: 79008 } } }] }],
    });
    assert.equal(spec?.specName, "Subtlety");
    assert.deepEqual(spec?.talents, [{ name: "Elusiveness", spellId: 79008, description: null }]);
  });
});

describe("gear", () => {
  it("cleans enchant strings", () => {
    assert.equal(
      cleanEnchant("Enchanted: Enchant Helm - Empowered Blessing of Speed |A:Professions-ChatIcon-Quality-12-Tier2:20:20|a"),
      "Empowered Blessing of Speed",
    );
    assert.equal(cleanEnchant("Enchanted: +41 Intellect & +4% Mana"), "+41 Intellect & +4% Mana");
    assert.equal(cleanEnchant("|cFF00FF00Enchanted: Akil'zon's Swiftness|r"), "Akil'zon's Swiftness");
  });

  it("reads sets, crafted items, embellishments and gems", () => {
    const gear = extractGear({
      equipped_items: [
        {
          item: { id: 271519 },
          slot: { type: "HEAD" },
          name: "Monkey King's Unyielding Visage",
          quality: { type: "EPIC" },
          level: { value: 292 },
          enchantments: [{ display_string: "Enchanted: Enchant Helm - Empowered Blessing of Speed", enchantment_slot: { type: "PERMANENT" } }],
          sockets: [{ item: { id: 240918, name: "Flawless Masterful Lapis" }, display_string: "+16 Versatility & +7 Mastery" }],
          set: { item_set: { id: 2061, name: "Guile of the Monkey King" } },
        },
        {
          item: { id: 244557 },
          slot: { type: "WAIST" },
          name: "Thalassian Competitor's Leather Belt",
          quality: { type: "EPIC" },
          level: { value: 292 },
          limit_category: "Unique-Equipped: Embellished (2)",
          spells: [{ spell: { id: 1283697, name: "Arcanoweave Lining" } }],
          modified_crafting_stat: [{ id: 49 }],
          sockets: [{ item: { id: 240918, name: "Flawless Masterful Lapis" }, display_string: "+16 Versatility & +7 Mastery" }, { socket_type: { type: "PRISMATIC" } }],
        },
      ],
    });
    assert.equal(gear[0]?.set, "Guile of the Monkey King");
    assert.equal(gear[0]?.enchant, "Empowered Blessing of Speed");
    assert.equal(gear[0]?.crafted, false);
    assert.equal(gear[1]?.crafted, true);
    assert.equal(gear[1]?.embellishment, "Arcanoweave Lining");
    assert.equal(gear[1]?.gems.length, 1, "an empty socket isn't a gem");
    assert.deepEqual(gemSummary(gear), [{ gem: { itemId: 240918, name: "Flawless Masterful Lapis", effect: "+16 Versatility & +7 Mastery" }, count: 2 }]);
  });
});

describe("stats", () => {
  it("picks the main stat and the best of melee/spell/ranged", () => {
    const stats = extractStats({
      health: 568860,
      power: 273000,
      power_type: { name: "Mana" },
      strength: { effective: 267 },
      agility: { effective: 618 },
      intellect: { effective: 2440 },
      stamina: { effective: 28443 },
      melee_crit: { value: 5, rating_normalized: 0 },
      spell_crit: { value: 24.9, rating_normalized: 900 },
      melee_haste: { value: 5.2, rating_normalized: 229 },
      mastery: { value: 37.05, rating_normalized: 579 },
      versatility: 1564,
      versatility_damage_done_bonus: 28.96,
    })!;
    assert.deepEqual(stats.primary, { name: "Intellect", value: 2440 });
    assert.deepEqual(stats.crit, { percent: 24.9, rating: 900 });
    assert.deepEqual(stats.versatility, { percent: 28.96, rating: 1564 });
    assert.equal(stats.powerType, "Mana");
    assert.equal(extractStats(null), null);
  });
});
