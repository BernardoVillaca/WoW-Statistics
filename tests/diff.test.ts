import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { diffBoard, toRows, type BoardRow, type StoredRow } from "../src/collector/diff";
import type { LeaderboardEntry } from "../src/lib/blizzard";
import { characterKey } from "../src/lib/wow";

function entry(id: number, rank: number, rating: number, played: number, won: number, faction = "HORDE", realmId = 11): LeaderboardEntry {
  return {
    character: { name: `P${id}`, id, realm: { id: realmId, slug: realmId === 11 ? "tichondrius" : `realm-${realmId}` } },
    faction: { type: faction },
    rank,
    rating,
    season_match_statistics: { played, won, lost: played - won },
  };
}

function stored(rows: BoardRow[]): Map<number, StoredRow> {
  return new Map(rows.map((r) => [r.characterId, { rank: r.rank, rating: r.rating, played: r.played, won: r.won, lost: r.lost, faction: r.faction }]));
}

describe("toRows", () => {
  it("maps entries and drops repeats and malformed ones", () => {
    const rows = toRows([
      entry(1, 1, 3000, 10, 7),
      entry(1, 2, 2990, 10, 7),
      { rank: 3, rating: 2900 } as unknown as LeaderboardEntry,
      entry(2, 3, 2900, 5, 2, "ALLIANCE"),
    ]);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[1], {
      characterId: characterKey(11, 2),
      blizzardId: 2,
      name: "P2",
      realmId: 11,
      realmSlug: "tichondrius",
      rank: 3,
      rating: 2900,
      played: 5,
      won: 2,
      lost: 3,
      faction: "ALLIANCE",
    });
  });

  it("keeps two players who share a Blizzard id on different realms", () => {
    const rows = toRows([entry(7, 1, 2500, 10, 5, "HORDE", 11), entry(7, 2, 2400, 10, 5, "ALLIANCE", 1566)]);
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0]?.characterId, rows[1]?.characterId);
    assert.deepEqual(rows.map((r) => r.blizzardId), [7, 7]);
  });

  it("tolerates missing statistics and unknown factions", () => {
    const [row] = toRows([{ character: { name: "X", id: 9, realm: { id: 1, slug: "a" } }, rank: 1, rating: 1500, faction: { type: "NEUTRAL" } }]);
    assert.equal(row?.played, 0);
    assert.equal(row?.faction, null);
  });
});

describe("diffBoard", () => {
  const before = toRows([entry(1, 1, 3000, 10, 7), entry(2, 2, 2900, 20, 11), entry(3, 3, 2800, 30, 15)]);

  it("first read: everything is new, no activity yet", () => {
    const diff = diffBoard(new Map(), before);
    assert.equal(diff.upserts.length, 3);
    assert.deepEqual(diff.removed, []);
    assert.deepEqual(diff.events, []);
  });

  it("an unchanged board writes nothing", () => {
    const diff = diffBoard(stored(before), toRows([entry(1, 1, 3000, 10, 7), entry(2, 2, 2900, 20, 11), entry(3, 3, 2800, 30, 15)]));
    assert.deepEqual(diff, { upserts: [], removed: [], returned: [], events: [] });
  });

  it("records games played, rating moves, rank-only moves and players who dropped off", () => {
    const after = toRows([
      entry(2, 1, 3050, 23, 14), // played 3, won all, +150, now first
      entry(1, 2, 3000, 10, 7), // didn't play, pushed down a rank
      entry(4, 3, 2850, 40, 25), // new to the board
    ]);
    const diff = diffBoard(stored(before), after);
    assert.deepEqual(
      diff.upserts.map((r) => r.blizzardId),
      [2, 1, 4],
    );
    assert.deepEqual(diff.removed, [characterKey(11, 3)]);
    assert.deepEqual(diff.events, [{ characterId: characterKey(11, 2), rating: 3050, ratingDelta: 150, playedDelta: 3, wonDelta: 3, lostDelta: 0, rank: 1 }]);
  });

  it("counts the games of a player who dropped off and came back", () => {
    // Player 5 left the board at 2290 after 40 games and returns at 2350 after 52.
    const departed = new Map([[characterKey(11, 5), { rating: 2290, played: 40, won: 20, lost: 20 }]]);
    const diff = diffBoard(stored(before), toRows([...[1, 2, 3].map((id) => entry(id, id, 3100 - id * 100, id * 10, id * 10 - 3)), entry(5, 4, 2350, 52, 28)]), departed);
    assert.deepEqual(diff.returned, [characterKey(11, 5)]);
    assert.deepEqual(diff.events.find((e) => e.characterId === characterKey(11, 5)), {
      characterId: characterKey(11, 5),
      rating: 2350,
      ratingDelta: 60,
      playedDelta: 12,
      wonDelta: 8,
      lostDelta: 4,
      rank: 4,
    });
  });

  it("a returning player who didn't play has no activity but still uses up the record", () => {
    const departed = new Map([[characterKey(11, 5), { rating: 2290, played: 40, won: 20, lost: 20 }]]);
    const diff = diffBoard(new Map(), toRows([entry(5, 1, 2290, 40, 20)]), departed);
    assert.deepEqual(diff.returned, [characterKey(11, 5)]);
    assert.deepEqual(diff.events, []);
  });

  it("a games count that went down is a change but never negative activity", () => {
    const diff = diffBoard(stored(before), toRows([entry(1, 1, 3000, 4, 2), entry(2, 2, 2900, 20, 11), entry(3, 3, 2800, 30, 15)]));
    assert.equal(diff.upserts.length, 1);
    assert.deepEqual(diff.events, []);
  });
});
