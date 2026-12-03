-- Who ran a key and when, for the Activity page: every member of every run on the weekly boards
-- that finished in the last week. Kept 8 days. A board lists a realm's top 500 runs of a dungeon,
-- so on busy realms the lowest keys can drop off before they are read.
CREATE TABLE mplus_runs (
  region         text        NOT NULL,
  season         integer     NOT NULL,
  character_id   bigint      NOT NULL,
  completed_at   timestamptz NOT NULL,
  dungeon        integer     NOT NULL,
  keystone_level integer     NOT NULL,
  spec_id        integer,
  PRIMARY KEY (region, character_id, completed_at, dungeon)
);
CREATE INDEX mplus_runs_time ON mplus_runs (region, completed_at);
