import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boardName, characterKey, classColor, isPvpTitle, raceIconFile, RACE_ICON_FILES, namespace, parseBoardName, pvpTitleWeight, slugify, specKey } from "../src/lib/wow";

describe("board names", () => {
  it("parses team, overall and per-spec boards", () => {
    assert.deepEqual(parseBoardName("3v3"), { bracket: "3v3", specKey: null });
    assert.deepEqual(parseBoardName("rbg"), { bracket: "rbg", specKey: null });
    assert.deepEqual(parseBoardName("5v5"), { bracket: "5v5", specKey: null });
    assert.deepEqual(parseBoardName("shuffle-overall"), { bracket: "shuffle", specKey: null });
    assert.deepEqual(parseBoardName("shuffle-deathknight-blood"), { bracket: "shuffle", specKey: "deathknight-blood" });
    assert.deepEqual(parseBoardName("blitz-demonhunter-devourer"), { bracket: "blitz", specKey: "demonhunter-devourer" });
  });

  it("returns null for names it doesn't know, so new brackets are skipped not misfiled", () => {
    for (const name of ["10v10", "shuffle", "shuffle-", "blitz-mage", "SHUFFLE-mage-frost", "arena-3v3", "shuffle-mage-frost-extra"]) {
      assert.equal(parseBoardName(name), null, name);
    }
  });

  it("builds the board to show for a bracket", () => {
    assert.equal(boardName("3v3"), "3v3");
    assert.equal(boardName("shuffle"), "shuffle-overall");
    assert.equal(boardName("blitz", "mage-frost"), "blitz-mage-frost");
  });
});

describe("spec keys", () => {
  it("match Blizzard's board naming", () => {
    assert.equal(slugify("Death Knight"), "deathknight");
    assert.equal(slugify("Beast Mastery"), "beastmastery");
    assert.equal(specKey("Demon Hunter", "Devourer"), "demonhunter-devourer");
    assert.equal(specKey("Shaman", "Restoration"), "shaman-restoration");
  });
});

describe("namespaces", () => {
  it("adds -classic- for Classic", () => {
    assert.equal(namespace("dynamic", "retail", "us"), "dynamic-us");
    assert.equal(namespace("profile", "classic", "eu"), "profile-classic-eu");
    assert.equal(namespace("static", "classic", "us"), "static-classic-us");
  });
});

describe("character keys", () => {
  it("are unique per realm and stay exact as JavaScript numbers", () => {
    assert.notEqual(characterKey(11, 155707230), characterKey(1566, 155707230));
    const big = characterKey(6361, 2 ** 31 - 1);
    assert.ok(Number.isSafeInteger(big));
    assert.equal(big % 2 ** 32, 2 ** 31 - 1);
  });
});

describe("race icons", () => {
  it("map race and gender to WoW's icon files", () => {
    assert.equal(raceIconFile("Human", "FEMALE"), "race_human_female.jpg");
    assert.equal(raceIconFile("Undead", "MALE"), "race_undead_male.jpg");
    assert.equal(raceIconFile("Blood Elf", "MALE"), "achievement_character_bloodelf_male.jpg");
    assert.equal(raceIconFile("Highmountain Tauren", "FEMALE"), "achievement_alliedrace_highmountaintauren.jpg");
    assert.equal(raceIconFile("Mag'har Orc", "MALE"), "achievement_alliedrace_magharorc.jpg");
    assert.equal(raceIconFile("Kul Tiran", "MALE"), null, "no icon on the CDN");
    assert.equal(raceIconFile(null, "MALE"), null);
    assert.ok(RACE_ICON_FILES.includes("race_worgen_female.jpg"));
    assert.equal(new Set(RACE_ICON_FILES).size, RACE_ICON_FILES.length);
  });
});

describe("class colours", () => {
  it("falls back to grey for unknown classes", () => {
    assert.equal(classColor(8), "#3FC7EB");
    assert.equal(classColor(null), classColor(999));
  });
});

describe("PvP titles", () => {
  it("keeps seasonal titles", () => {
    for (const name of [
      "Gladiator: Legion Season 3",
      "Venomous Gladiator: Midnight Season 2",
      "Venomous Legend: Midnight Season 2",
      "Hero of the Horde: Venomous",
      "Duelist: Warlords Season 1",
      "Challenger: Season 14",
      "Grievous Gladiator: Season 14 (2v2)",
      "Elite: The War Within Season 1",
    ]) {
      assert.ok(isPvpTitle(name), name);
    }
  });

  it("drops mounts and look-alikes", () => {
    for (const name of [
      "Vindictive Gladiator's Storm Dragon",
      "Keystone Challenger",
      "Iron Docks Challenger",
      "Heroic: Warlord Zon'ozz",
      "Collector: Warlord's Branding Irons",
      "Legend of the Past",
      "Hero of the Frostwolf Clan",
      "Gladiator",
    ]) {
      assert.ok(!isPvpTitle(name), name);
    }
  });

  it("sorts rank-one titles before Gladiator before Duelist", () => {
    const sorted = ["Duelist: Season 15", "Gladiator: Legion Season 3", "Venomous Gladiator: Midnight Season 2"].sort(
      (a, b) => pvpTitleWeight(a) - pvpTitleWeight(b),
    );
    assert.deepEqual(sorted, ["Venomous Gladiator: Midnight Season 2", "Gladiator: Legion Season 3", "Duelist: Season 15"]);
  });
});
