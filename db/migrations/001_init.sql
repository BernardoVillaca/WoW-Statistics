-- Innate Gaming schema. One set of tables for every game version, region, season and bracket
-- (the old site had a copy of each leaderboard table per region and bracket).
-- game: 'retail' | 'classic'; region: 'us' | 'eu'.

CREATE TABLE seasons (
  game            text        NOT NULL,
  id              integer     NOT NULL,
  name            text,
  starts_at       timestamptz,
  is_current      boolean     NOT NULL DEFAULT false,
  -- Finished seasons: when the final copy of every board was taken.
  final_synced_at timestamptz,
  PRIMARY KEY (game, id)
);

CREATE TABLE classes (
  game     text    NOT NULL,
  id       integer NOT NULL,
  name     text    NOT NULL,
  slug     text    NOT NULL,
  icon_url text,
  PRIMARY KEY (game, id)
);

CREATE TABLE specs (
  game     text    NOT NULL,
  id       integer NOT NULL,
  class_id integer NOT NULL,
  name     text    NOT NULL,
  -- "deathknight-blood", the key in Blizzard's board names and our URLs.
  key      text    NOT NULL,
  role     text,
  icon_url text,
  PRIMARY KEY (game, id)
);
CREATE UNIQUE INDEX specs_key ON specs (game, key);

CREATE TABLE realms (
  game   text    NOT NULL,
  region text    NOT NULL,
  id     integer NOT NULL,
  slug   text    NOT NULL,
  name   text    NOT NULL,
  PRIMARY KEY (game, region, id)
);
CREATE INDEX realms_slug ON realms (game, region, slug);

-- One row per leaderboard Blizzard publishes for a season ("3v3", "shuffle-mage-frost", ...).
CREATE TABLE boards (
  game        text        NOT NULL,
  region      text        NOT NULL,
  season      integer     NOT NULL,
  board       text        NOT NULL,
  bracket     text        NOT NULL,
  -- Per-spec Solo Shuffle / Blitz boards.
  spec_id     integer,
  entry_count integer     NOT NULL DEFAULT 0,
  synced_at   timestamptz,
  PRIMARY KEY (game, region, season, board)
);

-- Blizzard character ids are only unique within a realm (two players on different realms can
-- share one), so a character is keyed by id = realm_id * 2^32 + blizzard_id (see characterKey).
CREATE TABLE characters (
  game           text        NOT NULL,
  region         text        NOT NULL,
  id             bigint      NOT NULL,
  blizzard_id    integer     NOT NULL,
  name           text        NOT NULL,
  realm_id       integer,
  realm_slug     text        NOT NULL,
  faction        text,
  class_id       integer,
  -- Active spec from the profile, or the spec of a per-spec board until the profile is read.
  spec_id        integer,
  race           text,
  gender         text,
  level          integer,
  guild          text,
  -- HTTP status of the last profile read (200, 404 for deleted/transferred, 403 hidden).
  profile_status smallint,
  profile_at     timestamptz,
  last_login_at  timestamptz,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (game, region, id)
);
CREATE INDEX characters_realm_name ON characters (game, region, realm_slug, lower(name));
CREATE INDEX characters_name_prefix ON characters (lower(name) text_pattern_ops);

-- The current state of every board. Players who drop off a board are deleted on the next sync.
CREATE TABLE entries (
  game         text        NOT NULL,
  region       text        NOT NULL,
  season       integer     NOT NULL,
  board        text        NOT NULL,
  character_id bigint      NOT NULL,
  rank         integer     NOT NULL,
  rating       integer     NOT NULL,
  played       integer     NOT NULL,
  won          integer     NOT NULL,
  lost         integer     NOT NULL,
  faction      text,
  -- Last time this row's rank, rating, record or faction changed (rows that didn't move are
  -- not rewritten on each sync; boards.synced_at says how fresh the board is).
  changed_at   timestamptz NOT NULL,
  PRIMARY KEY (game, region, season, board, character_id)
);
CREATE INDEX entries_rank ON entries (game, region, season, board, rank);
CREATE INDEX entries_character ON entries (game, region, character_id);

-- Every time a player's games-played count moves between two syncs: the raw material for the
-- activity pages and rating charts. Old rows are pruned (EVENT_RETENTION_DAYS).
CREATE TABLE rating_events (
  id           bigserial   PRIMARY KEY,
  game         text        NOT NULL,
  region       text        NOT NULL,
  season       integer     NOT NULL,
  board        text        NOT NULL,
  character_id bigint      NOT NULL,
  observed_at  timestamptz NOT NULL,
  rating       integer     NOT NULL,
  rating_delta integer     NOT NULL,
  played_delta integer     NOT NULL,
  won_delta    integer     NOT NULL,
  lost_delta   integer     NOT NULL,
  rank         integer     NOT NULL
);
CREATE INDEX rating_events_scope_time ON rating_events (game, region, season, observed_at DESC);
CREATE INDEX rating_events_character ON rating_events (game, region, character_id, observed_at);

-- Title cutoffs Blizzard publishes per season (rank-one titles, Hero, Legend, ...).
CREATE TABLE cutoffs (
  game           text        NOT NULL,
  region         text        NOT NULL,
  season         integer     NOT NULL,
  bracket        text        NOT NULL,
  achievement_id integer     NOT NULL,
  title          text        NOT NULL,
  faction        text,
  spec_id        integer,
  rating         integer     NOT NULL,
  synced_at      timestamptz NOT NULL
);
CREATE INDEX cutoffs_scope ON cutoffs (game, region, season);

-- Talents, titles and honor read live for a profile page, cached so a popular profile costs
-- one set of API calls every few hours.
CREATE TABLE character_details (
  game         text        NOT NULL,
  region       text        NOT NULL,
  character_id bigint      NOT NULL,
  fetched_at   timestamptz NOT NULL,
  data         jsonb       NOT NULL,
  PRIMARY KEY (game, region, character_id)
);

-- Collector bookkeeping: when each job last ran and how it went.
CREATE TABLE collector_jobs (
  job          text        PRIMARY KEY,
  last_run_at  timestamptz,
  last_ok_at   timestamptz,
  last_error   text,
  last_summary text,
  duration_ms  integer
);
