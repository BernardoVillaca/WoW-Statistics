-- Mythic+ (Retail). Blizzard has no region-wide Mythic+ ladder: only each connected realm's
-- weekly top runs per dungeon (up to 500). A player's rating is the sum of their best run score
-- per dungeon, so it's rebuilt here from every realm's weekly boards.

CREATE TABLE mplus_seasons (
  region     text        NOT NULL,
  id         integer     NOT NULL,
  name       text,
  starts_at  timestamptz,
  is_current boolean     NOT NULL DEFAULT false,
  periods    integer[]   NOT NULL DEFAULT '{}',
  PRIMARY KEY (region, id)
);

CREATE TABLE mplus_dungeons (
  id   integer PRIMARY KEY,
  name text    NOT NULL
);

-- One connected realm's weekly board for one dungeon, as last read. final: read after the week
-- ended, so it won't change again.
CREATE TABLE mplus_boards (
  region          text        NOT NULL,
  season          integer     NOT NULL,
  connected_realm integer     NOT NULL,
  dungeon         integer     NOT NULL,
  period          integer     NOT NULL,
  runs            integer     NOT NULL,
  last_modified   text,
  synced_at       timestamptz NOT NULL,
  final           boolean     NOT NULL DEFAULT false,
  PRIMARY KEY (region, season, connected_realm, dungeon, period)
);

-- Each character's best timed run per dungeon this season.
CREATE TABLE mplus_best (
  region         text        NOT NULL,
  season         integer     NOT NULL,
  character_id   bigint      NOT NULL,
  dungeon        integer     NOT NULL,
  score          real        NOT NULL,
  keystone_level integer     NOT NULL,
  duration_ms    integer     NOT NULL,
  completed_at   timestamptz NOT NULL,
  spec_id        integer,
  PRIMARY KEY (region, season, character_id, dungeon)
);

-- The ladder: ratings rebuilt from mplus_best after each crawl. spec_id: the spec of the
-- character's best run.
CREATE TABLE mplus_ratings (
  region         text    NOT NULL,
  season         integer NOT NULL,
  character_id   bigint  NOT NULL,
  rank           integer NOT NULL,
  rating         real    NOT NULL,
  best_level     integer NOT NULL,
  dungeons       integer NOT NULL,
  spec_id        integer,
  faction        text,
  PRIMARY KEY (region, season, character_id)
);
CREATE INDEX mplus_ratings_rank ON mplus_ratings (region, season, rank);

-- Rating lines: the season's keystone achievements (Conqueror 1500 ... Legend 3000, from
-- Blizzard's achievement data) and the top 0.1% title line (worked out from the ladder).
-- players: how many are at or above it.
CREATE TABLE mplus_cutoffs (
  region         text    NOT NULL,
  season         integer NOT NULL,
  key            text    NOT NULL,
  name           text    NOT NULL,
  rating         real    NOT NULL,
  players        integer NOT NULL,
  achievement_id integer,
  PRIMARY KEY (region, season, key)
);
