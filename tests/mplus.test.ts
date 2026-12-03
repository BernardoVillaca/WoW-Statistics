import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MythicRun } from "../src/lib/blizzard";
import { achievementRating, bestRuns, keyLabel, keystoneAchievementPattern, profileBests, recentRunMembers, titlePosition } from "../src/lib/mplus";
import { characterKey } from "../src/lib/wow";

const member = (id: number, realm = 57, spec = 261, faction = "ALLIANCE") => ({
  profile: { name: `P${id}`, id, realm: { id: realm, slug: realm === 57 ? "illidan" : "tichondrius" } },
  faction: { type: faction },
  specialization: { id: spec },
});
const run = (level: number, score: number, members: ReturnType<typeof member>[], at = 1796241988000): MythicRun => ({
  keystone_level: level,
  duration: 1950384,
  completed_timestamp: at,
  members,
  mythic_rating: { rating: score },
});

describe("Mythic+ runs", () => {
  it("keeps each character's best run on a board", () => {
    const { characters, best } = bestRuns(249, [run(20, 480.5, [member(1), member(2)]), run(23, 530.9, [member(1), member(3, 11)])]);
    assert.equal(characters.size, 3);
    const p1 = best.find((b) => b.characterId === characterKey(57, 1))!;
    assert.equal(p1.score, 530.9);
    assert.equal(p1.keystoneLevel, 23);
    assert.equal(best.find((b) => b.characterId === characterKey(57, 2))!.score, 480.5);
    assert.equal(characters.get(characterKey(11, 3))!.realmSlug, "tichondrius");
  });

  it("lists every member of each recent run, once per run", () => {
    const old = run(25, 560, [member(9)], 1_000);
    const fresh = run(20, 480, [member(1), member(2, 57, 250)], 2_000_000);
    const members = recentRunMembers(249, [old, fresh, fresh], 1_000_000);
    assert.deepEqual(
      members.map((m) => [m.characterId, m.keystoneLevel, m.specId]),
      [
        [characterKey(57, 1), 20, 261],
        [characterKey(57, 2), 20, 250],
      ],
    );
    assert.equal(members[0]!.completedAt.getTime(), 2_000_000);
  });

  it("skips runs and members it can't place", () => {
    const broken = { ...run(20, 400, [member(1)]), mythic_rating: undefined };
    const { best } = bestRuns(249, [broken, run(20, 400, [{ faction: { type: "HORDE" } } as never])]);
    assert.deepEqual(best, []);
  });

  it("a rating is the sum of the best run per dungeon (Sickosa: 4264.2)", () => {
    const scores = [531.5283, 530.42487, 531.20154, 530.8967, 531.19666, 545.7346, 531.7794, 531.4464];
    assert.equal(Math.round(scores.reduce((a, b) => a + b, 0) * 10) / 10, 4264.2);
  });
});

describe("Mythic+ cutoffs", () => {
  it("finds the season's rating achievements and their ratings", () => {
    const pattern = keystoneAchievementPattern("Mythic+ Dungeons (Midnight Season 2)")!;
    assert.ok(pattern.test("Midnight Keystone Legend: Season 2"));
    assert.ok(!pattern.test("Midnight Keystone Legend: Season 1"));
    assert.ok(!pattern.test("Midnight Keystone Explorer: Season 2"), "Explorer has no rating");
    assert.equal(pattern.exec("Midnight Keystone Hero: Season 2")?.[1], "Hero");
    assert.equal(achievementRating("Attain a Mythic+ Rating of at least 2500 during Midnight Season 2."), 2500);
    assert.equal(achievementRating("Complete a Mythic+ dungeon within the time limit."), null);
    assert.equal(keystoneAchievementPattern("Season 2"), null);
  });

  it("puts the title line at the top 0.1% of rated players", () => {
    assert.equal(titlePosition(312_450), 312);
    assert.equal(titlePosition(500), 1);
    assert.equal(titlePosition(0), 0);
  });

  it("labels keys", () => {
    assert.equal(keyLabel(24), "+24");
    assert.equal(keyLabel(null), "–");
  });
});

describe("Mythic+ profiles", () => {
  // Mortalbladee's Voidscar Arena and Altar of Fangs: a timed and an over-time best each.
  const run = (dungeon: number, level: number, timed: boolean, runScore: number, mapScore: number) => ({
    dungeon: { id: dungeon },
    keystone_level: level,
    is_completed_within_time: timed,
    duration: 1_800_000,
    completed_timestamp: 1796241988000,
    mythic_rating: { rating: runScore },
    map_rating: { rating: mapScore },
    members: [{ character: { id: 7 }, specialization: { id: 71 } }],
  });
  it("keeps one run per dungeon, scored as the dungeon", () => {
    const bests = profileBests([run(585, 16, false, 319.8, 500.0), run(585, 21, true, 500.0, 500.0), run(588, 21, false, 319.0, 486.3), run(588, 20, true, 486.3, 486.3)], 7);
    assert.equal(bests.length, 2);
    assert.deepEqual(
      bests.map((b) => [b.dungeon, b.keystoneLevel, b.timed, b.score, b.specId]),
      [
        [585, 21, true, 500.0, 71],
        [588, 20, true, 486.3, 71],
      ],
    );
  });
  it("keeps an over-time run when it scored more", () => {
    const [best] = profileBests([run(249, 22, true, 500, 512), run(249, 23, false, 512, 512)], 7);
    assert.equal(best!.keystoneLevel, 23);
    assert.equal(best!.timed, false);
  });
});
