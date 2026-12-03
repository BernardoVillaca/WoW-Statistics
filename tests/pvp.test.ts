import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { staticVersion } from "../src/collector/state";
import { iconFileName, iconPath } from "../src/lib/icons";
import { bracketKeyFromHref, expansionOf, extractBracket, extractCareerHighs, extractPvpAchievements, itemPvpLevel, pvpAverageItemLevel, pvpMarkers, ratingColor } from "../src/lib/pvp";

describe("brackets", () => {
  it("reads bracket names from pvp-summary links", () => {
    const base = "https://us.api.blizzard.com/profile/wow/character/tichondrius/meepsweep/pvp-bracket";
    assert.equal(bracketKeyFromHref(`${base}/3v3?namespace=profile-us`), "3v3");
    assert.equal(bracketKeyFromHref(`${base}/shuffle-monk-mistweaver?namespace=profile-us`), "shuffle-monk-mistweaver");
    assert.equal(bracketKeyFromHref(`${base}/blitz-mage-frost`), "blitz-mage-frost");
    assert.equal(bracketKeyFromHref(`${base}/arena-skirmish`), null);
    assert.equal(bracketKeyFromHref(undefined), null);
  });

  it("extracts rating, record and spec", () => {
    assert.deepEqual(
      extractBracket("shuffle-monk-mistweaver", {
        rating: 3410,
        season_match_statistics: { played: 42, won: 41, lost: 1 },
        weekly_match_statistics: { played: 6 },
        specialization: { id: 270, name: "Mistweaver" },
      }),
      { key: "shuffle-monk-mistweaver", bracket: "shuffle", specId: 270, specName: "Mistweaver", rating: 3410, played: 42, won: 41, lost: 1, weeklyPlayed: 6 },
    );
    assert.equal(extractBracket("3v3", null), null);
    assert.equal(extractBracket("3v3", {}), null);
  });
});

describe("career highs", () => {
  it("finds the highest personal ratings in the statistics", () => {
    const highs = extractCareerHighs({
      categories: [
        { name: "Character", statistics: [{ id: 1, name: "Total deaths", quantity: 900 }] },
        {
          name: "Player vs. Player",
          sub_categories: [
            {
              name: "Rated Arenas",
              statistics: [
                { id: 595, name: "Highest 3v3 personal rating", quantity: 3462 },
                { id: 370, name: "Highest 2v2 personal rating", quantity: 2966 },
                { id: 596, name: "Highest 5v5 personal rating", quantity: 0 },
              ],
            },
            { name: "Battlegrounds", statistics: [{ id: 9, name: "Highest Battleground Rating", quantity: 2000 }] },
          ],
        },
      ],
    });
    assert.deepEqual(highs, { "3v3": 3462, "2v2": 2966, rbg: 2000 });
    assert.deepEqual(extractCareerHighs(null), {});
  });
});

describe("PvP achievements", () => {
  const raw = {
    total_points: 26805,
    achievements: [
      { achievement: { id: 400, name: "Just the Two of Us: 1750" }, completed_timestamp: 100 },
      { achievement: { id: 1159, name: "Just the Two of Us: 2200" }, completed_timestamp: 200 },
      { achievement: { id: 5267, name: "Three's Company: 2700" }, completed_timestamp: 300 },
      { achievement: { id: 11038, name: "Gladiator: Legion Season 3" }, completed_timestamp: 400 },
      { achievement: { id: 41032, name: "Gladiator: The War Within Season 2" }, completed_timestamp: 900 },
      { achievement: { id: 61000, name: "Galactic Gladiator: Midnight Season 1" }, completed_timestamp: 1000 },
      { achievement: { id: 61001, name: "Galactic Legend: Midnight Season 1" }, completed_timestamp: 1001 },
      { achievement: { id: 19500, name: "Legend: Dragonflight Season 4" }, completed_timestamp: 500 },
      { achievement: { id: 1, name: "Keystone Challenger" }, completed_timestamp: 50 },
      { achievement: { id: 2, name: "Gladiator: Season 3" } },
      { achievement: { id: 3, name: "Duelist: Midnight Season 1" }, completed_timestamp: 999 },
      { achievement: { id: 4, name: "Elite: Midnight Season 1" }, completed_timestamp: 998 },
      { achievement: { id: 5, name: "Venomous Marshal: Midnight Season 2" }, completed_timestamp: 997 },
    ],
  };

  it("counts only the four tracked titles, in grid order", () => {
    const result = extractPvpAchievements(raw);
    assert.equal(result.points, 26805);
    assert.deepEqual(
      result.highlights.map((h) => [h.key, h.count]),
      [
        ["r1", 1],
        ["gladiator", 2],
        ["r1-solo", 1],
        ["legend", 1],
      ],
    );
    assert.equal(result.highlights[1]?.achievementId, 41032, "icon from the most recent one");
  });

  it("lists only tracked titles, newest first, without look-alikes or unfinished ones", () => {
    assert.deepEqual(
      extractPvpAchievements(raw).seasonal.map((a) => a.id),
      [61001, 61000, 41032, 19500, 11038],
    );
  });

  it("groups titles by expansion", () => {
    assert.equal(expansionOf("Venomous Gladiator: Midnight Season 2"), "Midnight");
    assert.equal(expansionOf("Gladiator: The War Within Season 2"), "The War Within");
    assert.equal(expansionOf("Duelist: Warlords Season 1"), "Warlords of Draenor");
    assert.equal(expansionOf("Challenger: Season 14"), "Earlier seasons");
    assert.equal(expansionOf("Hero of the Horde: Venomous"), "Other titles");
  });
});

describe("rating colours", () => {
  it("follow the rank tiers", () => {
    assert.equal(ratingColor(3161), "#ff8000");
    assert.equal(ratingColor(2100), "#b768ff");
    assert.equal(ratingColor(1879), "#3d9bff");
    assert.equal(ratingColor(0), "#8a92a3");
  });
});

describe("stored assets", () => {
  it("names icon files from Blizzard's URLs and serves them locally", () => {
    assert.equal(iconFileName("https://render.worldofwarcraft.com/us/icons/56/135814.jpg"), "135814.jpg");
    assert.equal(iconFileName("https://render.worldofwarcraft.com/us/icons/56/INV_Helm_01.JPG?x=1"), "inv_helm_01.jpg");
    assert.equal(iconFileName("https://example.com/../../etc/passwd"), null);
    assert.equal(iconPath("135814.jpg"), "/icons/135814.jpg");
    assert.equal(iconFileName("https://render.worldofwarcraft.com/us/icons/56/ui_hordeicon.jpg"), "ui_hordeicon.jpg");
  });

  it("reads the game-data version from a response link", () => {
    assert.equal(staticVersion({ _links: { self: { href: "https://us.api.blizzard.com/data/wow/talent-tree/?namespace=static-12.1.7_71067-us" } } }), "12.1.7_71067");
    assert.equal(staticVersion({ _links: { self: { href: "https://us.api.blizzard.com/data/wow/x?namespace=static-classic-5.5.4_67732-us" } } }), "5.5.4_67732");
    assert.equal(staticVersion({}), null);
  });
});

describe("PvP item level", () => {
  const markers = pvpMarkers("retail", 42);
  const gear = (overrides: Record<string, { level: number; bonus?: number[] }>) =>
    Object.entries(overrides).map(([slot, item]) => ({ slot, ...item }));

  it("reads each item's level from its bonus marker", () => {
    assert.equal(itemPvpLevel({ slot: "HEAD", bonus: [12, 13658, 40] }, markers), 344);
    assert.equal(itemPvpLevel({ slot: "TRINKET_1", bonus: [13657] }, markers), 331);
    assert.equal(itemPvpLevel({ slot: "FEET", bonus: [12828, 13659, 13662] }, markers), 331, "Warmonger's");
    assert.equal(itemPvpLevel({ slot: "CHEST", bonus: [6652, 10390] }, markers), null, "PvE gear keeps its level");
    assert.equal(itemPvpLevel({ slot: "TABARD", bonus: [13658] }, markers), null, "tabards never count");
    assert.equal(itemPvpLevel({ slot: "HEAD", bonus: [13658] }, null), null, "no markers outside known seasons");
    assert.equal(pvpMarkers("classic", 42), null);
  });

  it("averages per item, a two-hander counting twice", () => {
    const slots = ["HEAD", "NECK", "SHOULDER", "BACK", "CHEST", "WRIST", "HANDS", "WAIST", "LEGS", "FEET", "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2"];
    const base = Object.fromEntries(slots.map((slot) => [slot, { level: 300, bonus: [13658] }]));
    // 14 x 344 + two-handed 300 (PvE, no marker) twice = 5416 / 16 = 338.5
    assert.equal(pvpAverageItemLevel(gear({ ...base, MAIN_HAND: { level: 300 }, SHIRT: { level: 1 } }), markers), 338);
    // Aspirant trinket at 331 and a marked main + off hand: (13 x 344 + 331 + 2 x 344) / 16
    assert.equal(
      pvpAverageItemLevel(gear({ ...base, TRINKET_2: { level: 250, bonus: [13657] }, MAIN_HAND: { level: 300, bonus: [13658] }, OFF_HAND: { level: 300, bonus: [13658] } }), markers),
      Math.floor((15 * 344 + 331) / 16),
    );
    assert.equal(pvpAverageItemLevel(gear(base), null), null);
  });
});
