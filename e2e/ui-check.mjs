// Browser check of every page against a running stack (default http://localhost:3100):
// status, console errors, horizontal scroll and layout shift on desktop and phone sizes, plus the
// main interactions. Uses the locally installed Chrome (CHROME_PATH to override).
//
//   npm run ui-check            # or: BASE_URL=http://localhost:3100 node e2e/ui-check.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const OUT = "e2e/shots";
mkdirSync(OUT, { recursive: true });
const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === "win32"
    ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "/usr/bin/google-chrome");

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
let failures = 0;
const check = (ok, message) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${message}`);
  if (!ok) failures++;
};

async function newPage(width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  await context.addInitScript(() => {
    window.__cls = 0;
    window.__shifts = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        window.__cls += entry.value;
        const sources = (entry.sources || []).map((s) => {
          const n = s.node;
          const tag = n && n.tagName ? `${n.tagName.toLowerCase()}.${(n.getAttribute("class") || "").split(/\s+/).slice(0, 3).join(".")}` : "?";
          return `${tag} y${Math.round(s.previousRect.y)}->${Math.round(s.currentRect.y)} h${Math.round(s.previousRect.height)}->${Math.round(s.currentRect.height)}`;
        });
        window.__shifts.push(`${entry.value.toFixed(4)} ${sources.join(" | ")}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${String(err).slice(0, 200)}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text().slice(0, 200)}`);
  });
  // The site must never make a visitor's browser talk to Blizzard (icons, models: all local).
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (/blizzard|worldofwarcraft|battle\.net/i.test(host)) errors.push(`external request: ${request.url().slice(0, 120)}`);
  });
  return { context, page, errors };
}

const PAGES = [
  { path: "/", heading: "World of Warcraft PvP leaderboards" },
  { path: "/leaderboards", heading: /3v3 Arena leaderboard/ },
  { path: "/leaderboards/2v2", heading: /2v2 Arena leaderboard/ },
  { path: "/leaderboards/rbg", heading: /Rated Battlegrounds leaderboard/ },
  { path: "/leaderboards/shuffle", heading: /Solo Shuffle: overall/ },
  { path: "/leaderboards/shuffle?spec=mage-frost", heading: /Solo Shuffle: Frost Mage/ },
  { path: "/leaderboards/blitz", heading: /Battleground Blitz: overall/ },
  { path: "/leaderboards/blitz?spec=demonhunter-devourer", heading: /Battleground Blitz: Devourer Demon Hunter/ },
  // Old addresses still work.
  { path: "/shuffle?spec=mage-frost", heading: /Solo Shuffle: Frost Mage/ },
  { path: "/blitz", heading: /Battleground Blitz: overall/ },
  { path: "/cutoffs", heading: "Title cutoffs" },
  { path: "/leaderboards/mplus", heading: /Mythic\+ leaderboard/ },
  { path: "/leaderboards/mplus?region=eu&class=8", heading: /Mythic\+: Mage/ },
  { path: "/statistics", heading: "Class and spec statistics" },
  { path: "/statistics?bracket=3v3&min=2100", heading: "Class and spec statistics" },
  { path: "/statistics?region=eu&role=tank&rank=1000", heading: "Class and spec statistics" },
  { path: "/statistics?game=classic&bracket=3v3", heading: "Class and spec statistics" },
  { path: "/activity", heading: "Activity" },
  { path: "/activity?region=eu&period=6&bracket=shuffle", heading: "Activity" },
  { path: "/activity?game=classic", heading: "Activity" },
  { path: "/activity?bracket=mplus&period=3", heading: "Activity" },
  { path: "/search?q=pet", heading: "Search players" },
  { path: "/about", heading: "About Innate Gaming" },
  { path: "/?region=eu", heading: "World of Warcraft PvP leaderboards" },
  { path: "/?game=classic", heading: "World of Warcraft PvP leaderboards" },
  { path: "/leaderboards/5v5?game=classic", heading: /5v5 Arena leaderboard/ },
  { path: "/leaderboards/3v3?season=41", heading: /3v3 Arena leaderboard/ },
];

for (const [width, height, label] of [
  [1280, 860, "desktop"],
  [390, 844, "phone"],
]) {
  const { context, page, errors } = await newPage(width, height);
  let characterPath = null;
  for (const item of PAGES) {
    errors.length = 0;
    const res = await page.goto(BASE + item.path, { waitUntil: "load" });
    const heading = page.getByRole("heading", { level: 1 });
    await heading.first().waitFor();
    const text = await heading.first().innerText();
    const headingOk = item.heading instanceof RegExp ? item.heading.test(text) : text === item.heading;
    await page.waitForTimeout(400);
    const cls = await page.evaluate(() => window.__cls);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(res.status() === 200 && headingOk, `${label} ${item.path}: ${res.status()} "${text}"`);
    check(cls < 0.01, `${label} ${item.path}: layout shift ${cls.toFixed(4)} ${cls >= 0.01 ? JSON.stringify(await page.evaluate(() => window.__shifts)) : ""}`);
    check(overflow <= 0, `${label} ${item.path}: no horizontal scroll (${overflow}px)`);
    check(errors.length === 0, `${label} ${item.path}: no errors ${errors.join(" | ")}`);
    const shot = item.path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
    await page.screenshot({ path: `${OUT}/${label}_${shot}.png`, fullPage: label === "desktop" });
    if (!characterPath && item.path === "/") {
      characterPath = await page.locator('a[href^="/character/"]').first().getAttribute("href");
    }
  }

  // A character page, found from the overview.
  if (characterPath) {
    errors.length = 0;
    const res = await page.goto(BASE + characterPath, { waitUntil: "load" });
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.waitForTimeout(400);
    const cls = await page.evaluate(() => window.__cls);
    check(res.status() === 200, `${label} character ${characterPath}: ${res.status()}`);
    for (const title of ["Ratings", "Gear", "Talents", "PvP achievements"]) {
      check(await page.getByRole("heading", { name: title, exact: true }).isVisible(), `${label} character: ${title} section`);
    }
    check((await page.locator("#ratings li").count()) >= 3, `${label} character: rating cards`);
    check((await page.locator('#talents [role="group"] button').count()) > 50, `${label} character: talent tree nodes`);
    check(await page.getByText("PvP talents").isVisible(), `${label} character: PvP talents`);
    check(cls < 0.01, `${label} character: layout shift ${cls.toFixed(4)}`);
    check((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, `${label} character: no horizontal scroll`);
    check(errors.length === 0, `${label} character: no errors ${errors.join(" | ")}`);
    const copy = page.getByRole("button", { name: "Copy build" });
    if (await copy.count()) {
      await copy.click();
      await page.getByRole("button", { name: "Copied" }).waitFor();
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      check(clip.length > 20, `${label} character: build code copied`);
    }
    // The character bar stays pinned under the site header.
    await page.mouse.wheel(0, 2500);
    await page.waitForTimeout(300);
    const pinned = await page.evaluate(() => {
      const bar = document.querySelector("main .sticky")?.getBoundingClientRect();
      const header = document.querySelector("header")?.getBoundingClientRect();
      return bar && header ? Math.abs(bar.top - header.bottom) : 999;
    });
    check(pinned <= 1, `${label} character: header bar stays pinned while scrolling (${pinned}px off)`);
    // Section links land below both bars.
    await page.locator('nav[aria-label="Character sections"] a[href="#gear"]').click();
    await page.waitForTimeout(400);
    const landing = await page.evaluate(() => {
      const section = document.getElementById("gear")?.getBoundingClientRect().top ?? 0;
      const bar = document.querySelector("main .sticky")?.getBoundingClientRect().bottom ?? 0;
      return Math.round(section - bar);
    });
    check(landing >= 0 && landing < 40, `${label} character: "Gear" link lands just below the bar (${landing}px)`);
    // Faction crests load (served from our own /icons).
    const crestOk = await page.locator('main img[src^="/icons/faction-"]').first().evaluate((img) => img.complete && img.naturalWidth > 0);
    check(crestOk, `${label} character: faction crest shows`);

    if (label === "desktop") {
      // PvP / PvE item levels: in PvP mode each item shows its own PvP level (344 conquest,
      // 331 honor) or, without one, its real level; the switch toggles; the choice survives a reload.
      const levels = () => page.locator("#gear li[tabindex] .tabular").evaluateAll((els) => els.map((el) => Number(el.innerText.trim())));
      const pvpButton = page.getByRole("group", { name: "Item level shown" }).getByRole("button").first();
      const pveButton = page.getByRole("group", { name: "Item level shown" }).getByRole("button").nth(1);
      if (await pvpButton.count()) {
        if ((await pvpButton.getAttribute("aria-pressed")) !== "true") await pvpButton.click();
        const pvp = await levels();
        await pveButton.click();
        const pve = await levels();
        const scaled = pvp.filter((level, i) => level !== pve[i]);
        check(scaled.length > 0 && scaled.every((level) => level === 344 || level === 331), `PvP mode: scaled items show 344/331 (${[...new Set(scaled)].join(", ")}; ${pvp.length - scaled.length} keep their level)`);
        await page.reload({ waitUntil: "load" });
        check((await pveButton.getAttribute("aria-pressed")) === "true", "item level mode survives a reload");
        await pvpButton.click();
      }
      // Item tooltip on hover, talent tooltip on hover, spec tabs, collapsible title groups.
      const item = page.locator("#gear li[tabindex]").first();
      await item.hover();
      check(await item.locator('[role="tooltip"]').isVisible(), "item tooltip shows on hover");
      const node = page.locator('#talents [role="group"] button').first();
      await node.hover();
      check(await node.locator('xpath=..').locator('[role="tooltip"]').isVisible(), "talent tooltip shows on hover");
      const groups = page.locator("#achievements details");
      if (await groups.count() > 1) {
        await groups.nth(1).locator("summary").click();
        check(await groups.nth(1).evaluate((el) => el.open), "a title group opens");
      }
      const tabs = page.getByRole("navigation", { name: "Specs" }).getByRole("link");
      if ((await tabs.count()) > 1) {
        const other = tabs.nth(1);
        const name = (await other.innerText()).split(/\s+/)[0].trim();
        await other.click();
        await page.waitForURL(/talents=\d+/);
        check((await page.locator("#talents header, #talents h3").allInnerTexts()).some((t) => t.toLowerCase().includes(name.toLowerCase())), `spec tab switches the tree to ${name}`);
      }
      check(errors.length === 0, `character interactions: no errors ${errors.join(" | ")}`);
    }
    await page.screenshot({ path: `${OUT}/${label}_character.png`, fullPage: label === "desktop" });
  } else {
    check(false, `${label}: found a character link on the overview`);
  }

  // 404s.
  const missing = await page.goto(`${BASE}/character/us/nowhere/nobody`, { waitUntil: "load" });
  check(missing.status() === 404, `${label} unknown character: 404`);
  const badBracket = await page.goto(`${BASE}/leaderboards/7v7`, { waitUntil: "load" });
  check(badBracket.status() === 404, `${label} unknown bracket: 404`);

  if (label === "desktop") {
    // Filters update the URL in place.
    await page.goto(`${BASE}/leaderboards/3v3`, { waitUntil: "load" });
    check((await page.getByRole("link", { name: "Guardian Druid", exact: true }).count()) === 0, "Guardian Druid isn't offered");
    check((await page.getByRole("link", { name: "Reset" }).count()) === 0, "Reset is hidden with nothing picked");
    const picker = (name) => page.getByRole("link", { name, exact: true });
    await picker("Mage").click();
    await page.waitForURL(/class=8/);
    await page.getByText(/ of [\d,]+ players/).waitFor();
    check(true, "picker: a class filters the 3v3 ladder");
    await picker("Mage").click();
    await page.waitForURL((url) => !url.search.includes("class="));
    check(true, "picker: clicking again removes it");
    await picker("Frost Mage").click();
    await page.waitForURL(/spec=mage-frost/);
    await picker("Holy Priest").click();
    await page.waitForURL(/spec=mage-frost(%2C|,)priest-holy/);
    const h1 = await page.getByRole("heading", { level: 1 }).innerText();
    check(/Frost Mage/.test(h1) && /Holy Priest/.test(h1), `picker: several specs at once (${h1})`);
    const reset = page.getByRole("link", { name: "Reset" });
    const resetBorder = await reset.evaluate((el) => getComputedStyle(el).borderTopWidth);
    check(resetBorder === "0px", `Reset shows once something is picked, without a border (${resetBorder})`);
    await reset.click();
    await page.waitForURL((url) => !url.search.includes("spec=") && !url.search.includes("class="));
    await reset.waitFor({ state: "detached" });
    check(true, "Reset clears the picks and hides itself");
    // Shuffle: two spec ladders merged by rating.
    await page.goto(`${BASE}/leaderboards/shuffle?spec=mage-fire,mage-frost`, { waitUntil: "load" });
    const ratings = (await page.locator("tbody tr td:nth-child(4)").allInnerTexts()).map((r) => Number(r.replace(/[^\d]/g, "")));
    const sorted = ratings.every((r, i) => i === 0 || ratings[i - 1] >= r);
    const mergedFirst = (await page.locator("tbody tr td").first().innerText()).trim();
    check(ratings.length > 10 && sorted && mergedFirst === "1", `Shuffle: Fire + Frost Mage merged by rating (${ratings.slice(0, 3).join(", ")}...)`);
    await page.getByLabel("Player or realm").fill("a");
    await page.waitForURL(/q=a/);
    check(true, "name filter: URL updates after typing");
    await page.getByRole("group", { name: "Faction" }).getByRole("button", { name: "Horde" }).click();
    await page.waitForURL(/faction=horde/);
    const firstFaction = await page.locator("tbody tr").first().innerText();
    check(/Horde/.test(firstFaction), "faction filter: rows are Horde");

    // One leaderboards section: tabs in order, no separate Shuffle/Blitz menu items.
    await page.goto(`${BASE}/leaderboards/3v3`, { waitUntil: "load" });
    const tabs = (await page.getByRole("navigation", { name: "Brackets" }).getByRole("link").allInnerTexts()).map((t) => t.split(/\s+/)[0]);
    check(tabs.join(",") === "3v3,Shuffle,2v2,Blitz,RBG,M+", `bracket tabs in order (${tabs.join(", ")})`);
    const menu = await page.getByRole("navigation", { name: "Sections" }).first().innerText();
    check(!/Solo Shuffle|Blitz/.test(menu), "main menu has no Shuffle/Blitz items");

    // Paging.
    await page.goto(`${BASE}/leaderboards/shuffle`, { waitUntil: "load" });
    await page.getByRole("link", { name: "Next" }).click();
    await page.waitForURL(/page=2/);
    const firstRank = await page.locator("tbody tr td").first().innerText();
    check(firstRank.trim() === "51", `next page starts at rank 51 (${firstRank.trim()})`);

    // Spec picker.
    await page.getByRole("link", { name: "Restoration Shaman" }).click();
    await page.waitForURL(/spec=shaman-restoration/);
    check(/Restoration Shaman/.test(await page.getByRole("heading", { level: 1 }).innerText()), "spec picker opens the spec board");

    // Region and season switches.
    await page.getByRole("group", { name: "Region" }).getByRole("link", { name: "EU" }).click();
    await page.waitForURL(/region=eu/);
    check(/spec=shaman-restoration/.test(page.url()), "region switch keeps the spec");
    await page.goto(`${BASE}/leaderboards/3v3`, { waitUntil: "load" });
    const seasonSelect = page.getByLabel("Season");
    if (await seasonSelect.count()) {
      const options = await seasonSelect.locator("option").count();
      check(options >= 2, `season picker lists ${options} seasons`);
      await seasonSelect.selectOption({ index: 1 });
      await page.waitForURL(/season=\d+/);
      // The scope line is styled uppercase, which innerText reflects.
      await page.getByText(/final standings/i).first().waitFor();
      check(true, "past season shows final standings");
    } else {
      check(false, "season picker present");
    }

    // Rank 1 colour: gold ranks are exactly the players at or above the published 3v3 cutoff.
    await page.goto(`${BASE}/leaderboards/3v3?page=2`, { waitUntil: "load" });
    const rankCells = await page.locator("tbody tr").evaluateAll((rows) =>
      rows.map((row) => ({
        gold: row.querySelector("td")?.className.includes("text-gold") ?? false,
        rating: Number(row.querySelectorAll("td")[3]?.textContent?.replace(/\D/g, "")),
      })),
    );
    const golds = rankCells.filter((r) => r.gold);
    const plain = rankCells.filter((r) => !r.gold);
    const lowestGold = Math.min(...golds.map((r) => r.rating));
    const highestPlain = Math.max(...plain.map((r) => r.rating));
    check(
      golds.length > 0 && plain.length > 0 && lowestGold > highestPlain && rankCells.findIndex((r) => !r.gold) === golds.length,
      `3v3: gold ranks stop at the Rank 1 cutoff (${golds.length} gold down to ${lowestGold}, then ${highestPlain})`,
    );

    // Leaderboards show when each player last played.
    for (const path of ["/leaderboards/3v3", "/leaderboards/mplus"]) {
      await page.goto(`${BASE}${path}`, { waitUntil: "load" });
      const heads = (await page.locator("thead th").allInnerTexts()).map((t) => t.trim().toLowerCase());
      const played = await page.locator("tbody tr td:last-child").allInnerTexts();
      check(heads.at(-1) === "last played" && played.every((t) => /ago$|^just now$|^–$/.test(t.trim())), `${path}: last played column (${played.filter((t) => t.trim() !== "–").length} of ${played.length} known)`);
    }

    // Mythic+: a tab after RBG, the ladder sorted by rating, gold ranks inside the top 0.1%,
    // the class picker filtering it, and the lines on the cutoffs page.
    await page.goto(`${BASE}/leaderboards/3v3`, { waitUntil: "load" });
    const tabNames = (await page.getByRole("navigation", { name: "Brackets" }).getByRole("link").allInnerTexts()).map((t) => t.split(/\s/)[0].trim());
    check(tabNames.at(-1) === "M+", `M+ is the last tab (${tabNames.join(", ")})`);
    await page.getByRole("navigation", { name: "Brackets" }).getByRole("link", { name: /^M\+/ }).click();
    await page.waitForURL(/\/leaderboards\/mplus/);
    const mythicRows = await page.locator("tbody tr").evaluateAll((rows) =>
      rows.map((row) => ({
        gold: row.querySelector("td")?.className.includes("text-gold") ?? false,
        rating: Number(row.querySelectorAll("td")[3]?.textContent?.replace(/\D/g, "")),
      })),
    );
    const mythicSorted = mythicRows.every((r, i) => i === 0 || mythicRows[i - 1].rating >= r.rating);
    check(mythicRows.length === 50 && mythicSorted, `M+: 50 players sorted by rating (${mythicRows.slice(0, 3).map((r) => r.rating).join(", ")}...)`);
    check(mythicRows[0].gold, "M+: the top player is inside the top 0.1% line");
    // A faction change gives a character a new id: still one row per player.
    const mythicLinks = await page.locator("tbody tr").evaluateAll((rows) => rows.map((row) => row.querySelector("a[href^='/character/']")?.getAttribute("href")?.toLowerCase()));
    check(new Set(mythicLinks).size === mythicLinks.length, `M+: no player listed twice (${mythicLinks.length - new Set(mythicLinks).size} repeats)`);
    await page.getByRole("link", { name: "Mage", exact: true }).first().click();
    await page.waitForURL(/class=8/);
    await page.getByText(/ of [\d,]+ players/).waitFor();
    check(/Mythic\+: Mage/.test(await page.getByRole("heading", { level: 1 }).innerText()), "M+: the class picker filters the ladder");
    // The ladder's #1 has a Mythic+ section with a best run per dungeon, linked from the bar.
    await page.goto(`${BASE}/leaderboards/mplus`, { waitUntil: "load" });
    await page.locator("tbody tr").first().getByRole("link").first().click();
    await page.waitForURL(/\/character\//);
    const mythicRuns = await page.locator("#mplus tbody tr").count();
    check(
      mythicRuns >= 1 && (await page.locator('nav[aria-label="Character sections"] a[href="#mplus"]').count()) === 1,
      `M+: the #1 player's page lists ${mythicRuns} dungeon bests`,
    );
    // A Mythic+ player with no PvP: equipped item level only, no honor, no empty PvP cards,
    // Mythic+ first. A PvP player keeps the PvP/PvE switch.
    await page.goto(`${BASE}/character/us/area-52/cartidk`, { waitUntil: "load" });
    const pveOnly = {
      toggle: await page.getByRole("group", { name: "Item level shown" }).count(),
      honor: await page.getByText(/Honor level/).count(),
      pvpCards: await page.locator("#ratings, #achievements, #history").count(),
      first: await page.locator("main section[id]").first().getAttribute("id"),
      level: (await page.locator("main .sticky").getByText(/^\d{3}$/).first().innerText().catch(() => "")).trim(),
    };
    check(
      pveOnly.toggle === 0 && pveOnly.honor === 0 && pveOnly.pvpCards === 0 && pveOnly.first === "mplus" && /^\d{3}$/.test(pveOnly.level),
      `M+ player without PvP: item level ${pveOnly.level || "?"} only, no honor or PvP cards, ${pveOnly.first} first`,
    );
    await page.goto(`${BASE}/character/eu/ravencrest/ladderowner`, { waitUntil: "load" });
    check(
      (await page.getByRole("group", { name: "Item level shown" }).count()) === 1 && (await page.locator("#ratings").count()) === 1,
      "PvP player: keeps the PvP/PvE item level switch and ratings",
    );
    await page.goto(`${BASE}/cutoffs`, { waitUntil: "load" });
    const mythicCard = page.locator("section", { has: page.getByRole("heading", { name: "Mythic+", exact: true }) });
    const lines = await mythicCard.locator("li").allInnerTexts();
    check(lines.length >= 5 && /Top 0\.1%/.test(lines[0]) && lines.some((l) => /Keystone Legend/.test(l)), `M+ cutoffs: ${lines.length} lines (${lines.map((l) => l.split(/\n/)[0]).join(", ")})`);

    // Activity: one window at a time (3h to 72h), brackets as tabs. A person who played two
    // brackets (or on two alts) counts once in the total, so it sits between the biggest bracket
    // and the sum of them all.
    await page.goto(`${BASE}/activity`, { waitUntil: "load" });
    const windowLinks = (await page.getByRole("navigation", { name: "Period" }).locator("a, span").allInnerTexts()).map((t) => t.trim());
    check(windowLinks.join(",") === "3h,6h,12h,24h,48h,72h", `activity: windows ${windowLinks.join(", ")}`);
    const activityTabs = (await page.getByRole("navigation", { name: "Brackets" }).getByRole("link").allInnerTexts()).map((t) => t.split(/\s/)[0].trim());
    check(activityTabs[0] === "All" && activityTabs.at(-1) === "M+", `activity: tabs ${activityTabs.join(", ")}`);
    const summary = await page.locator("section", { has: page.getByRole("heading", { name: /^Players · last \d+ hours$/ }) }).locator("li").evaluateAll((cells) =>
      Object.fromEntries(cells.map((cell) => [...cell.querySelectorAll("p")]).map(([label, players]) => [label.textContent.trim().replace("MYTHIC+", "Mythic+"), Number(players.textContent.replace(/\D/g, ""))])),
    );
    const pvpBrackets = ["3v3", "Shuffle", "2v2", "Blitz", "RBG"].filter((b) => b in summary).map((b) => summary[b]);
    check(
      summary.Total >= summary.PvP && summary.Total >= summary["Mythic+"] && summary.Total <= summary.PvP + summary["Mythic+"],
      `activity: total ${summary.Total} sits between PvP ${summary.PvP} / M+ ${summary["Mythic+"]} and their sum`,
    );
    check(
      summary.PvP >= Math.max(...pvpBrackets) && summary.PvP <= pvpBrackets.reduce((a, b) => a + b, 0),
      `activity: PvP ${summary.PvP} sits between the biggest bracket and the sum (${pvpBrackets.join(" + ")})`,
    );
    // Most active: a headed table, one row per player and bracket.
    const activeCard = page.locator("section", { has: page.getByRole("heading", { name: "Most active PvP players" }) });
    const activeHeads = (await activeCard.locator("thead th").allInnerTexts()).map((t) => t.trim().toLowerCase());
    check(activeHeads.join(",") === "#,player,bracket,games,win,rating", `activity: most active has headers (${activeHeads.join(", ")})`);
    const people = await activeCard.locator("tbody tr").evaluateAll((rows) =>
      rows.map((row) => {
        const cells = [...row.querySelectorAll("td")].map((td) => td.textContent.trim());
        return { key: `${row.querySelector("a")?.getAttribute("href")}|${cells[2]}`, bracket: cells[2], games: Number(cells[3].replace(/\D/g, "")), rate: Number(cells[4].replace(/\D/g, "")), rating: Number(cells[5].replace(/\D/g, "")) };
      }),
    );
    check(people.length > 0 && people.every((p, i) => i === 0 || people[i - 1].games >= p.games), `activity: most active sorted by games (${people.slice(0, 3).map((p) => `${p.games} ${p.bracket}`).join(", ")}...)`);
    check(new Set(people.map((p) => p.key)).size === people.length && people.every((p) => p.bracket && !p.bracket.includes("·")), "activity: one bracket per row, no player listed twice for the same bracket");
    check(people.some((p) => p.rate >= 20 && p.rate <= 80) && people.every((p) => p.rating > 0), `activity: win rates and ratings shown (${people.slice(0, 3).map((p) => `${p.rate}% @ ${p.rating}`).join(", ")})`);
    const climberHeads = (await page.locator("section", { has: page.getByRole("heading", { name: /^Biggest (PvP )?climbers/ }) }).locator("thead th").allInnerTexts()).map((t) => t.trim().toLowerCase());
    check(climberHeads.join(",") === "#,player,bracket,change,rating", `activity: climbers have headers (${climberHeads.join(", ")})`);
    // The by-rating list on a bracket / M+ tab: the card headed "N players · M games" (or runs).
    const fullList = () => page.locator("section", { has: page.getByRole("heading", { name: /^[\d,]+ players · [\d,]+ (games|runs)$/ }) });
    // All has the by-rating list too: every PvP bracket, a Bracket column, best rating first.
    const allList = page.locator("section", { has: page.getByRole("heading", { name: /^[\d,]+ PvP players · [\d,]+ games$/ }) });
    const allHeads = (await allList.locator("thead th").allInnerTexts()).map((t) => t.trim().toLowerCase());
    const allRatings = await allList.locator("tbody tr").evaluateAll((rows) => rows.map((row) => Number(row.querySelectorAll("td")[3]?.textContent?.replace(/\D/g, ""))));
    check(
      allHeads.includes("bracket") && allRatings.length === 50 && allRatings.every((r, i) => i === 0 || allRatings[i - 1] >= r),
      `activity: All lists PvP players by rating with their bracket (${allRatings.slice(0, 3).join(", ")}...)`,
    );
    // Side lists: 10 rows a page, each paged on its own.
    const sideRows = await activeCard.locator("tbody tr").count();
    check(sideRows === 10 && (await activeCard.getByRole("navigation", { name: "Pages" }).count()) === 1, `activity: most active shows ${sideRows} rows with its own pages`);
    await activeCard.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Next" }).click();
    await page.waitForURL(/ap=2/);
    const secondPageFirst = await page.locator("section", { has: page.getByRole("heading", { name: "Most active PvP players" }) }).locator("tbody tr td").first().innerText();
    check(secondPageFirst.trim() === "11" && !/cp=/.test(page.url()), `activity: most active page 2 starts at #${secondPageFirst.trim()}, climbers stay on page 1`);
    // The timeline: the picked window in six slots.
    const slots = await page.locator("section", { has: page.getByRole("heading", { name: /players · last \d+ hours \(UTC\)$/ }) }).locator("[data-slot]").count();
    check(slots === 6, `activity: timeline has ${slots} slots`);
    await page.goto(`${BASE}/activity`, { waitUntil: "load" });

    // Rating slider: moving the low end filters everything and keeps the range in the links.
    const lowest = page.getByRole("slider", { name: "Lowest rating" });
    const [sliderMin, sliderMax] = [Number(await lowest.getAttribute("min")), Number(await lowest.getAttribute("max"))];
    check(sliderMin < 1500 && sliderMax > 3000, `activity: rating slider runs ${sliderMin}–${sliderMax}`);
    await lowest.fill("2100");
    await page.waitForURL(/min=2100/);
    await page.getByRole("heading", { name: /rated 2,100\+/ }).waitFor();
    const filteredTotal = Number((await page.getByRole("navigation", { name: "Brackets" }).getByRole("link", { name: /^All/ }).innerText()).replace(/\D/g, ""));
    check(filteredTotal > 0 && filteredTotal < summary.Total, `activity: 2,100+ leaves ${filteredTotal} of ${summary.Total} players`);
    const shuffleHref = await page.getByRole("navigation", { name: "Brackets" }).getByRole("link", { name: /^Shuffle/ }).getAttribute("href");
    check(/min=2100/.test(shuffleHref ?? ""), "activity: tabs keep the rating range");
    await page.goto(`${BASE}${shuffleHref}`, { waitUntil: "load" });
    const filteredRatings = await fullList().locator("tbody tr").evaluateAll((rows) => rows.map((row) => Number(row.querySelectorAll("td")[2]?.textContent?.replace(/\D/g, ""))));
    check(filteredRatings.length > 0 && filteredRatings.every((r) => r >= 2100), `activity: Shuffle at 2,100+ lists only 2,100+ (lowest ${Math.min(...filteredRatings)})`);
    await page.goto(`${BASE}/activity`, { waitUntil: "load" });
    // A bracket tab lists everyone who played it, best rating first, as many as its count.
    await page.getByRole("navigation", { name: "Brackets" }).getByRole("link", { name: /^Shuffle/ }).click();
    await page.waitForURL(/bracket=shuffle/);
    const shuffleCount = Number((await page.getByRole("navigation", { name: "Brackets" }).getByRole("link", { name: /^Shuffle/ }).innerText()).replace(/\D/g, ""));
    const shuffleRatings = await fullList().locator("tbody tr").evaluateAll((rows) => rows.map((row) => Number(row.querySelectorAll("td")[2]?.textContent?.replace(/\D/g, ""))));
    const heading = await fullList().getByRole("heading").first().innerText();
    check(
      shuffleRatings.length === Math.min(50, shuffleCount) && shuffleRatings.every((r, i) => i === 0 || shuffleRatings[i - 1] >= r) && heading.startsWith(`${shuffleCount.toLocaleString("en-US")} players`),
      `activity: Shuffle tab lists ${shuffleRatings.length} of ${shuffleCount} by rating (${shuffleRatings.slice(0, 3).join(", ")}...)`,
    );
    // Every tab keeps the players strip, the open bracket marked; and has its own side lists.
    const marked = await page.locator("section", { has: page.getByRole("heading", { name: /^Players · last/ }) }).locator('a[aria-current="page"]').innerText();
    check(/^shuffle/i.test(marked.trim()), `activity: the strip stays on the Shuffle tab, Shuffle marked (${marked.trim().split(/\s+/)[0]})`);
    const shuffleSides = await page.getByRole("heading", { name: /^(Most active|Biggest) Shuffle/ }).count();
    check(shuffleSides === 2, "activity: Shuffle tab has its own most active and climbers");
    await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "3h" }).click();
    await page.waitForURL(/period=3/);
    check(/bracket=shuffle/.test(page.url()), "activity: changing the window keeps the tab");
    await page.goto(`${BASE}/activity?bracket=mplus`, { waitUntil: "load" });
    const mythicActive = await fullList().locator("tbody tr").evaluateAll((rows) =>
      rows.map((row) => Number(row.querySelectorAll("td")[2]?.textContent?.replace(/\D/g, "") || 0)),
    );
    check(mythicActive.length > 0 && mythicActive.every((r, i) => i === 0 || mythicActive[i - 1] >= r), `activity: M+ tab lists players by rating (${mythicActive.slice(0, 3).join(", ")}...)`);
    check((await page.getByRole("heading", { name: /^(Most active Mythic\+ players|Highest keys)$/ }).count()) === 2, "activity: M+ tab has most active and highest keys");

    // Alts: characters sharing a Battle.net account, best first.
    await page.goto(`${BASE}/character/eu/ravencrest/ladderowner`, { waitUntil: "load" });
    const altsHeading = page.locator("#alts h2");
    if (await altsHeading.count()) {
      const altRows = await page.locator("#alts tbody tr").count();
      check(/Alts \(\d+\)/.test(await altsHeading.innerText()) && altRows > 0, `alts: ${await altsHeading.innerText()} listed`);
      check(await page.locator('nav[aria-label="Character sections"] a[href="#alts"]').count() === 1, "alts: linked from the pinned bar");
    } else {
      check(false, "alts: Ladderowner's account is known");
    }

    // Statistics: rating by spec, sorted by the compared rank; the rank switch and role filter.
    await page.goto(`${BASE}/statistics?region=eu`, { waitUntil: "load" });
    const ridgeValues = async () =>
      page.locator('nav[aria-label="Compare at"]').locator("xpath=ancestor::section").locator("li[tabindex] > span.tabular").evaluateAll((els) =>
        els.map((el) => Number(el.innerText.replace(/\D/g, "")) || null),
      );
    const byRank = async () => (await ridgeValues()).filter((v) => v != null);
    const at100 = await byRank();
    check(at100.length > 20 && at100.every((v, i) => i === 0 || at100[i - 1] >= v), `rating by spec: ${at100.length} specs sorted by #100 (${at100.slice(0, 3).join(", ")}...)`);
    const ridgeRow = page.locator('nav[aria-label="Compare at"]').locator("xpath=ancestor::section").locator("li[tabindex]").first();
    await ridgeRow.hover();
    check(await ridgeRow.locator('[role="tooltip"]').isVisible(), "rating by spec: a row shows its numbers on hover");
    await page.getByRole("navigation", { name: "Compare at" }).getByRole("link", { name: "#1", exact: true }).click();
    await page.waitForURL(/rank=1(&|$)/);
    const at1 = await byRank();
    check(at1[0] >= at100[0] && at1.every((v, i) => i === 0 || at1[i - 1] >= v), `rating by spec: #1 re-sorts (${at1.slice(0, 3).join(", ")}...)`);
    await page.getByLabel("Role").selectOption("healer");
    await page.waitForURL(/role=healer/);
    await page.waitForFunction(() => document.querySelectorAll('section:has(nav[aria-label="Compare at"]) li[tabindex]').length < 10);
    const healers = await page.locator('section:has(nav[aria-label="Compare at"]) li[tabindex]').count();
    check(healers >= 5 && healers <= 8 && /rank=1(&|$)/.test(page.url()), `role filter: ${healers} healer specs, rank kept`);

    // Search from the header.
    await page.goto(BASE, { waitUntil: "load" });
    await page.getByRole("searchbox", { name: "Search players" }).fill("pet");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/search\?q=pet/);
    check((await page.locator("main li").count()) > 0, "header search finds players");
  }
  await context.close();
}

await browser.close();
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
