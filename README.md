# Innate Gaming

World of Warcraft PvP leaderboards and statistics for Retail and Classic, US and EU: 3v3, 2v2,
5v5 (Classic), rated battlegrounds, every Solo Shuffle and Blitz spec ladder, title cutoffs,
class/spec representation, live activity, and character pages with ratings, gear, talent trees
and PvP achievements.

## How it fits together

```
Blizzard Battle.net API ──► collector ──► Postgres ◄── web (Next.js) ◄── visitors
                            (the only thing         (reads the database only;
                             that talks to           never calls Blizzard, has
                             Blizzard)               no Blizzard keys)
```

**The website never calls Blizzard, and neither do visitors' browsers.** Everything a page
shows comes from our database, filled by the collector. Static data is fetched once and reused
forever:

| Data | Read from Blizzard | Stored as |
|---|---|---|
| Leaderboards (182 boards, ~485k rows) | checked every 10 min; only boards Blizzard republished are downloaded (`If-Modified-Since`) | `entries`; only changed rows are written; `rating_events` for activity, dated by Blizzard's publish time; `departed_entries` so players who fall out of the top 5,000 and come back still have their games counted |
| Classes, specs, realms | once per game patch (1 request/day to check) | `classes`, `specs`, `realms` |
| Talent trees + tooltips (40 specs) | once per game patch | `talent_trees` |
| PvP achievements (~820) + descriptions | once per game patch | `achievement_info` |
| Icons (spells, items, classes, specs, achievements) | once each, forever | `icon_files`, served at `/icons/<file>` |
| Player profile: race, gender, class; account (Retail pet collection, for alts) | once per ranked player (PvP ladders and the Mythic+ top 5,000), best first | `characters` (`account_key`: the account's oldest pet id) |
| Mythic+ (Retail): every connected realm's weekly top runs per dungeon (~1,400 boards per week, US+EU) | backfills the season once (newest weeks first), then the current week hourly and each finished week once after the reset; 5 minutes per run, sharing the profile pace | `mplus_best` (best run per character and dungeon), rebuilt into `mplus_ratings` (rating = sum of best dungeon scores, exactly as Blizzard computes it) |
| Mythic+ top 1,000 per region | each player's own Mythic+ profile, daily (adds over-time runs, which weekly boards don't list) | `mplus_best`, `mplus_profiles` |
| Mythic+ lines | the season's Keystone Conqueror/Master/Hero/Legend ratings from Blizzard's achievement data, once per season; the top 0.1% title line from the ladder | `mplus_cutoffs` |
| Character snapshot: gear and item tooltips, talents, stats, all bracket ratings, career bests, achievements, model | when someone opens the page, at most once a day | `character_details`; the model as a ~40 KB WebP in `character_renders` |

How a character page gets its data:

1. The page reads `character_details`. If it's there and under a day old, that's it (about 0.25 s).
2. Otherwise it adds a row to `character_requests` and sends `NOTIFY`. The collector picks it
   up within a second, reads about 12 profile endpoints, and stores the snapshot, with icons and
   the model saved locally.
3. A first-ever view waits for that, about 5 s. A stale snapshot is shown straight away while
   the refresh runs.

The collector keeps inside Blizzard's quota. The per-hour total is capped by
`API_MAX_PER_HOUR` (default 30,000 of Blizzard's 36,000), and within it:

- one-off profile reads are paced at `PROFILE_PER_SECOND`;
- snapshots are capped at `SNAPSHOT_PER_HOUR`;
- the leaderboard refresh always has room.

## Run it

```bash
cp .env.example .env        # Blizzard client id/secret + a database password
docker compose up -d --build
```

Open <http://localhost:3100>.

- **About a minute after start:** the first leaderboards appear.
- **Over the next half hour:** classes for team-bracket players fill in.
- **In the first minutes:** talent trees and the achievement catalog are read.

Data status is on `/about`. Logs: `docker compose logs -f collector`.

### Development

```bash
npm install
docker compose up -d db                 # just the database
# DATABASE_URL=postgres://innate:<password>@localhost:5440/innate in .env
npm run collector                       # in one terminal
npm run dev                             # http://localhost:3100
```

Checks:

```bash
npm run typecheck && npm run lint && npm test
npm run ui-check     # against a running stack: every page, desktop + phone, no layout shift,
                     # no console errors, and no request to any Blizzard host
node e2e/shot.mjs <url> <out.png>   # one page: screenshot, load time, layout shift
```

## Deploying next to another app

The stack only binds `127.0.0.1:3100` (web) and `127.0.0.1:5440` (Postgres). Put the site behind
the existing reverse proxy, e.g. a Caddy site block `stats.example.com { reverse_proxy
127.0.0.1:3100 }`. Icons are served with a one-year immutable cache header, so Cloudflare keeps
them at the edge.

Memory is capped at 1 GB for Postgres and 512 MB each for web and collector.

## Configuration

See `.env.example`. Useful knobs (collector only):

| Setting | Default | What it does |
|---|---|---|
| `BOARD_INTERVAL_MINUTES` | 10 | How often every leaderboard is checked. Blizzard's CDN caches them for 10 minutes; unchanged ones cost a 304, not a download |
| `PAST_SEASONS` | 3 | Finished seasons kept for the season picker |
| `API_MAX_PER_HOUR` | 30000 | The collector's share of Blizzard's hourly quota |
| `PROFILE_PER_SECOND` | 6 | Pace of one-off profile reads (matters only for a first-run backfill) |
| `SNAPSHOT_PER_HOUR` | 4500 | Requests for character snapshots (~300 characters/h) |
| `EVENT_RETENTION_DAYS` | 45 | How long rating changes (activity, charts) are kept |
