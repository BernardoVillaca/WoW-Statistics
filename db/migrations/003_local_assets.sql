-- The website never calls Blizzard: everything it shows comes from these tables, filled by the
-- collector. Icons and talent tooltips are fetched once and kept; character gear and talents
-- once per snapshot.

-- Icon images, downloaded once from Blizzard's CDN and served by the site at /icons/<name>.
CREATE TABLE icon_files (
  name         text        PRIMARY KEY,
  content_type text        NOT NULL,
  bytes        bytea       NOT NULL,
  fetched_at   timestamptz NOT NULL
);

-- Which icon file a spell, item, class or spec uses (icons.url is where it came from).
ALTER TABLE icons ADD COLUMN file text;

-- Character model: trimmed to the character and converted to WebP once per snapshot.
CREATE TABLE character_renders (
  game         text        NOT NULL,
  region       text        NOT NULL,
  character_id bigint      NOT NULL,
  content_type text        NOT NULL,
  bytes        bytea       NOT NULL,
  fetched_at   timestamptz NOT NULL,
  PRIMARY KEY (game, region, character_id)
);

-- A character page asks for a (fresh) snapshot here; the collector picks it up within seconds
-- (LISTEN/NOTIFY on "character_requests").
CREATE TABLE character_requests (
  game         text        NOT NULL,
  region       text        NOT NULL,
  character_id bigint      NOT NULL,
  requested_at timestamptz NOT NULL,
  PRIMARY KEY (game, region, character_id)
);

-- Achievement name, description and icon: static, so read once per achievement and kept.
CREATE TABLE achievement_info (
  game        text        NOT NULL,
  id          integer     NOT NULL,
  name        text        NOT NULL,
  description text,
  icon        text,
  fetched_at  timestamptz NOT NULL,
  PRIMARY KEY (game, id)
);

-- Small collector state, e.g. the game-data version the talent trees were read for.
CREATE TABLE collector_state (
  key        text        PRIMARY KEY,
  value      text        NOT NULL,
  updated_at timestamptz NOT NULL
);
