import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cutoffLabel } from "../src/lib/pvp";
import { axisTicks, parseSpecRank, ridgeDomain, ridgePath } from "../src/lib/ridgeline";
import { specRole } from "../src/lib/wow";

const at = (r1: number | null, r10: number | null, r100: number | null, r1000: number | null) => ({ at: { 1: r1, 10: r10, 100: r100, 1000: r1000 } });

describe("rating by spec", () => {
  it("fits the compared rank's typical specs, leaving near-empty ladders off the edge", () => {
    const rows = [at(3320, 3010, 2700, 2210), at(3200, 2950, 2650, 2000), at(3150, 2900, 2600, 1900), at(3100, 2850, 2550, 1500), at(3050, 2800, 2400, 1880), at(2100, 1500, 150, null)];
    // #100: quartiles 2400..2650, fence 2025, so the 150 tank ladder is left out.
    assert.deepEqual(ridgeDomain(rows, 100, 0), [1900, 3400]);
    // #1000: five specs have one (1500, 1880, 1900, 2000, 2210): fence 1700 leaves 1500 out.
    assert.deepEqual(ridgeDomain(rows, 1000, 0), [1600, 3400]);
  });

  it("falls back to the deepest rank any spec has, and respects the rating floor", () => {
    assert.deepEqual(ridgeDomain([at(3200, 2900, 2450, null), at(3000, 2700, null, null)], 1000, 0), [2300, 3200]);
    assert.deepEqual(ridgeDomain([at(3320, 3010, 2700, 2210)], 1000, 2400), [2400, 3400]);
  });

  it("picks round ticks for the span", () => {
    assert.deepEqual(axisTicks(2300, 3000), [2300, 2400, 2500, 2600, 2700, 2800, 2900, 3000]);
    assert.deepEqual(axisTicks(2300, 3200), [2400, 2600, 2800, 3000, 3200]);
    assert.deepEqual(axisTicks(1700, 3400), [2000, 2500, 3000]);
  });

  it("closes the ridge on the baseline and peaks at the row's own maximum", () => {
    const path = ridgePath([{ from: 2000, count: 5 }, { from: 2050, count: 10 }], 50, 2000, 2100);
    assert.match(path, /^M0,100/);
    assert.match(path, /L1000,100Z$/);
    assert.match(path, /L750\.0,10\.0/, "the fullest bucket reaches the top margin");
  });

  it("reads the compared rank from the URL", () => {
    assert.equal(parseSpecRank("1000", 100), 1000);
    assert.equal(parseSpecRank("5", 100), 100);
    assert.equal(parseSpecRank(undefined, 10), 10);
  });
});

describe("roles", () => {
  it("splits damage specs into melee and ranged", () => {
    assert.equal(specRole("retail", { key: "mage-fire", role: "DAMAGE" }), "ranged");
    assert.equal(specRole("retail", { key: "rogue-subtlety", role: "DAMAGE" }), "melee");
    assert.equal(specRole("retail", { key: "hunter-survival", role: "DAMAGE" }), "melee");
    assert.equal(specRole("classic", { key: "hunter-survival", role: "DAMAGE" }), "ranged");
    assert.equal(specRole("retail", { key: "demonhunter-devourer", role: "DAMAGE" }), "ranged");
    assert.equal(specRole("retail", { key: "priest-discipline", role: "HEALER" }), "healer");
    assert.equal(specRole("retail", { key: "monk-brewmaster", role: "TANK" }), "tank");
  });
});

describe("cutoff labels", () => {
  it("names Retail's rank-one titles and Classic's ladder titles", () => {
    assert.equal(cutoffLabel("retail", "Venomous Legend: Midnight Season 2"), "Rank 1");
    assert.equal(cutoffLabel("classic", "Grievous Gladiator: Season 14 (3v3)"), "Grievous Gladiator");
    assert.equal(cutoffLabel("classic", "Duelist: Season 14"), "Duelist");
    assert.equal(cutoffLabel("classic", "[DNT] Hero of the Faction - Season 14"), "Hero");
  });
});
