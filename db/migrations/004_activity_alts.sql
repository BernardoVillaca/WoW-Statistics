-- When Blizzard last published each board (its Last-Modified header). Sent back as
-- If-Modified-Since, so an unchanged board costs a 304 instead of ~2 MB, and used as the time of
-- the games found in it.
ALTER TABLE boards ADD COLUMN last_modified text;
ALTER TABLE boards ADD COLUMN published_at timestamptz;

-- The last record of players who dropped off a board (boards only list the top 5,000), so the
-- games they played while off it are still counted when they come back. Current season only.
CREATE TABLE departed_entries (
  game         text        NOT NULL,
  region       text        NOT NULL,
  season       integer     NOT NULL,
  board        text        NOT NULL,
  character_id bigint      NOT NULL,
  rating       integer     NOT NULL,
  played       integer     NOT NULL,
  won          integer     NOT NULL,
  lost         integer     NOT NULL,
  left_at      timestamptz NOT NULL,
  PRIMARY KEY (game, region, season, board, character_id)
);

-- Which Battle.net account a character is on: the id of the oldest pet in its pet collection,
-- which is shared by every character of the account (Retail only; Classic has no pet API).
-- Characters with the same key are alts. pets_at: when the collection was read.
ALTER TABLE characters ADD COLUMN account_key bigint;
ALTER TABLE characters ADD COLUMN pets_at timestamptz;
CREATE INDEX characters_account ON characters (game, region, account_key) WHERE account_key IS NOT NULL;
