import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanSeasonName, keptSeasons } from "../src/collector/jobs/seasons";
import { bracketFromType } from "../src/collector/jobs/cutoffs";
import { DETAILS_VERSION, extractDetails } from "../src/lib/details";
import { signed, timeAgo, winRate } from "../src/lib/format";
import { characterHref, positiveInt, withScope } from "../src/lib/urls";

describe("seasons", () => {
  it("keeps the current season and the N before it", () => {
    assert.deepEqual(keptSeasons([38, 39, 40, 41, 42], 42, 3), [39, 40, 41, 42]);
    assert.deepEqual(keptSeasons([38, 39, 40, 41, 42], 42, 0), [42]);
    assert.deepEqual(keptSeasons([41, 42], 42, 3), [41, 42]);
  });

  it("cleans Blizzard's season names", () => {
    assert.equal(cleanSeasonName("Player vs. Player (Midnight Season 2)", "retail", 42), "Midnight Season 2");
    assert.equal(cleanSeasonName(null, "classic", 14), "Classic Season 14");
    assert.equal(cleanSeasonName("", "retail", 40), "Season 40");
  });
});

describe("cutoffs", () => {
  it("maps Blizzard bracket types", () => {
    assert.equal(bracketFromType("ARENA_3v3"), "3v3");
    assert.equal(bracketFromType("BATTLEGROUNDS"), "rbg");
    assert.equal(bracketFromType("BLITZ"), "blitz");
    assert.equal(bracketFromType("SOMETHING_NEW"), "something_new");
  });
});

describe("urls", () => {
  const scope = { game: "retail" as const, region: "us" as const, season: 42, currentSeason: 42 };
  it("leaves defaults out", () => {
    assert.equal(withScope("/shuffle", scope), "/shuffle");
    assert.equal(withScope("/shuffle", scope, { spec: "mage-frost", page: null }), "/shuffle?spec=mage-frost");
  });
  it("keeps non-default game, region and season", () => {
    assert.equal(withScope("/cutoffs", { game: "classic", region: "eu", season: 13, currentSeason: 14 }), "/cutoffs?game=classic&region=eu&season=13");
  });
  it("builds character links", () => {
    assert.equal(characterHref("retail", "us", "area-52", "Gelatø"), "/character/us/area-52/gelat%C3%B8");
    assert.equal(characterHref("classic", "eu", "firemaw", "Abc"), "/character/eu/firemaw/abc?game=classic");
  });
  it("parses page numbers strictly", () => {
    assert.equal(positiveInt("3"), 3);
    for (const bad of ["0", "-1", "1e3", "abc", "", undefined, "9999999999"]) assert.equal(positiveInt(bad), null, String(bad));
  });
});

describe("format", () => {
  it("formats deltas, win rates and ages", () => {
    assert.equal(signed(12), "+12");
    assert.equal(signed(-1200), "−1,200");
    assert.equal(winRate(7, 3), "70%");
    assert.equal(winRate(0, 0), "–");
    const now = Date.UTC(2026, 0, 1, 12);
    assert.equal(timeAgo(new Date(now - 30_000), now), "just now");
    assert.equal(timeAgo(new Date(now - 4 * 60_000), now), "4 min ago");
    assert.equal(timeAgo(null, now), "never");
  });
});

describe("profile details", () => {
  it("collects item level, model, gear, stats, loadouts, ratings, records and achievements", () => {
    const details = extractDetails({
      profile: { id: 1, name: "Petkick", equipped_item_level: 292, active_title: { display_string: "Galactic Gladiator {name}" } },
      specs: {
        active_specialization: { id: 252, name: "Unholy" },
        specializations: [{ specialization: { id: 252, name: "Unholy" }, loadouts: [{ is_active: true, talent_loadout_code: "CODE123" }] }],
      },
      achievements: {
        total_points: 26805,
        achievements: [
          { achievement: { id: 2, name: "Venomous Gladiator: Midnight Season 2" }, completed_timestamp: 2000 },
          { achievement: { id: 5267, name: "Three's Company: 2700" }, completed_timestamp: 1500 },
        ],
      },
      pvp: { honor_level: 2897, honorable_kills: 76999 },
      equipment: { equipped_items: [{ item: { id: 5 }, slot: { type: "HEAD" }, name: "Helm", quality: { type: "EPIC" }, level: { value: 292 } }] },
      media: { assets: [{ key: "avatar", value: "a.jpg" }, { key: "main-raw", value: "m.png" }] },
      statistics: { health: 100, intellect: { effective: 50 } },
      brackets: [
        { key: "2v2", data: { rating: 1879, season_match_statistics: { played: 39, won: 38, lost: 1 } } },
        { key: "3v3", data: { rating: 3161, season_match_statistics: { played: 377, won: 279, lost: 98 } } },
        { key: "rbg", data: null },
      ],
      achievementStatistics: {
        categories: [
          {
            name: "Player vs. Player",
            sub_categories: [{ name: "Rated Arenas", statistics: [{ id: 595, name: "Highest 3v3 personal rating", quantity: 3462 }] }],
          },
        ],
      },
    });
    assert.equal(details.version, DETAILS_VERSION);
    assert.equal(details.activeTitle, "Galactic Gladiator Petkick");
    assert.equal(details.itemLevel, 292);
    assert.equal(details.render, "m.png");
    assert.equal(details.gear[0]?.name, "Helm");
    assert.equal(details.stats?.primary?.name, "Intellect");
    assert.equal(details.loadouts[0]?.code, "CODE123");
    assert.deepEqual(
      details.ratings.map((r) => [r.key, r.rating]),
      [
        ["3v3", 3161],
        ["2v2", 1879],
      ],
    );
    assert.deepEqual(details.careerHighs, { "3v3": 3462 });
    assert.equal(details.achievements.points, 26805);
    assert.equal(details.honorLevel, 2897);
  });

  it("copes with a profile that has nothing else", () => {
    const details = extractDetails({
      profile: { id: 1, name: "X" },
      specs: null,
      achievements: null,
      pvp: null,
      equipment: null,
      media: null,
      statistics: null,
      brackets: [],
      achievementStatistics: null,
    });
    assert.deepEqual(details.gear, []);
    assert.deepEqual(details.loadouts, []);
    assert.deepEqual(details.ratings, []);
    assert.deepEqual(details.achievements, { points: null, highlights: [], seasonal: [] });
    assert.equal(details.stats, null);
    assert.equal(details.render, null);
  });
});
