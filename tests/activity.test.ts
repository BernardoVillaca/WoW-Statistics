import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publishedAt } from "../src/collector/jobs/boards";
import { accountKey } from "../src/collector/jobs/profiles";
import { titleCutoff, type CutoffLine } from "../src/lib/pvp";

describe("board publish time", () => {
  const readAt = new Date("2026-12-03T06:19:51Z");
  it("uses Blizzard's Last-Modified", () => {
    assert.equal(publishedAt("Thu, 3 Dec 2026 03:35:20 GMT", readAt).toISOString(), "2026-12-03T03:35:20.000Z");
  });
  it("falls back to the read time for a missing, future or stale header", () => {
    assert.equal(publishedAt(null, readAt), readAt);
    assert.equal(publishedAt("not a date", readAt), readAt);
    assert.equal(publishedAt("Fri, 4 Dec 2026 06:00:00 GMT", readAt), readAt);
    assert.equal(publishedAt("Mon, 30 Nov 2026 06:00:00 GMT", readAt), readAt);
  });
});

describe("account key", () => {
  it("is the oldest pet's id", () => {
    assert.equal(accountKey({ pets: [{ id: 411414972 }, { id: 411414970 }, { id: 411414971 }] }), 411414970);
  });
  it("is null without pets", () => {
    assert.equal(accountKey(null), null);
    assert.equal(accountKey({ pets: [] }), null);
    assert.equal(accountKey({}), null);
  });
});

describe("title cutoffs", () => {
  const cutoffs: CutoffLine[] = [
    { bracket: "3v3", specId: null, faction: null, rating: 2976 },
    { bracket: "shuffle", specId: 64, faction: null, rating: 2905 },
    { bracket: "shuffle", specId: 72, faction: null, rating: 3040 },
    { bracket: "blitz", specId: 64, faction: "HORDE", rating: 2600 },
    { bracket: "blitz", specId: 64, faction: "ALLIANCE", rating: 2550 },
    { bracket: "rbg", specId: null, faction: "HORDE", rating: 2698 },
  ];
  it("picks the line for the bracket, spec and faction", () => {
    assert.equal(titleCutoff(cutoffs, "3v3", 64, "HORDE"), 2976);
    assert.equal(titleCutoff(cutoffs, "shuffle", 72, null), 3040);
    assert.equal(titleCutoff(cutoffs, "blitz", 64, "ALLIANCE"), 2550);
    assert.equal(titleCutoff(cutoffs, "rbg", null, "HORDE"), 2698);
  });
  it("has no line without the spec or faction a bracket splits by, or for 2v2", () => {
    assert.equal(titleCutoff(cutoffs, "shuffle", null, null), null);
    assert.equal(titleCutoff(cutoffs, "rbg", null, "ALLIANCE"), null);
    assert.equal(titleCutoff(cutoffs, "2v2", null, null), null);
  });
  it("takes the top title when several are published (Classic)", () => {
    const classic: CutoffLine[] = [2100, 2601, 1961].map((rating) => ({ bracket: "3v3", specId: null, faction: null, rating }));
    assert.equal(titleCutoff(classic, "3v3", null, null), 2601);
  });
});
