import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { coveredSpecs, EMPTY, normalize, parseSelection, toggleClass, toggleSpec, toParams } from "../src/lib/selection";

const SPECS = [
  { key: "mage-arcane", classId: 8 },
  { key: "mage-fire", classId: 8 },
  { key: "mage-frost", classId: 8 },
  { key: "priest-discipline", classId: 5 },
  { key: "priest-holy", classId: 5 },
  { key: "priest-shadow", classId: 5 },
];

describe("leaderboard multi-select", () => {
  it("parses the URL, ignoring unknown classes and specs", () => {
    assert.deepEqual(parseSelection("8,99,x", "priest-holy,druid-guardian", SPECS), { classIds: [8], specKeys: ["priest-holy"] });
    assert.deepEqual(parseSelection(undefined, undefined, SPECS), EMPTY);
  });

  it("toggles classes and specs on and off", () => {
    let s = toggleClass(EMPTY, 8, SPECS);
    assert.deepEqual(s, { classIds: [8], specKeys: [] });
    s = toggleSpec(s, { key: "priest-holy", classId: 5 }, SPECS);
    assert.deepEqual(s, { classIds: [8], specKeys: ["priest-holy"] });
    s = toggleSpec(s, { key: "priest-holy", classId: 5 }, SPECS);
    assert.deepEqual(s, { classIds: [8], specKeys: [] });
    s = toggleClass(s, 8, SPECS);
    assert.deepEqual(s, EMPTY);
  });

  it("clicking a spec of a picked class drops just that spec", () => {
    const s = toggleSpec({ classIds: [8], specKeys: [] }, { key: "mage-fire", classId: 8 }, SPECS);
    assert.deepEqual(s, { classIds: [], specKeys: ["mage-arcane", "mage-frost"] });
  });

  it("picking every spec of a class becomes the class", () => {
    const s = toggleSpec({ classIds: [], specKeys: ["mage-arcane", "mage-frost"] }, { key: "mage-fire", classId: 8 }, SPECS);
    assert.deepEqual(s, { classIds: [8], specKeys: [] });
    assert.deepEqual(normalize({ classIds: [5], specKeys: ["priest-holy"] }, SPECS), { classIds: [5], specKeys: [] });
  });

  it("covers specs and writes URL params", () => {
    const s = { classIds: [5], specKeys: ["mage-frost"] };
    assert.deepEqual(coveredSpecs(s, SPECS), ["mage-frost", "priest-discipline", "priest-holy", "priest-shadow"]);
    assert.deepEqual(toParams(s), { class: "5", spec: "mage-frost" });
    assert.deepEqual(toParams(EMPTY), { class: null, spec: null });
  });
});
