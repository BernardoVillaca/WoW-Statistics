-- Weekly boards only list timed runs, but an over-time run still counts for rating. The top of
-- the ladder (which decides the title line) is therefore read from each player's own Mythic+
-- profile once a day, which has every best run, timed or not.
ALTER TABLE mplus_best ADD COLUMN timed boolean NOT NULL DEFAULT true;

CREATE TABLE mplus_profiles (
  region       text        NOT NULL,
  season       integer     NOT NULL,
  character_id bigint      NOT NULL,
  read_at      timestamptz NOT NULL,
  status       integer     NOT NULL,
  rating       real,
  PRIMARY KEY (region, season, character_id)
);
