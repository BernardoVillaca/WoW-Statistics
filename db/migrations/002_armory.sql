-- Character page armory: talent tree layouts (one per retail spec, refreshed weekly by the
-- collector) and a shared icon cache for spells and items.

CREATE TABLE talent_trees (
  game       text        NOT NULL,
  spec_id    integer     NOT NULL,
  tree_id    integer     NOT NULL,
  -- Compact layout (see TreeLayout in src/lib/armory.ts), icons included.
  data       jsonb       NOT NULL,
  fetched_at timestamptz NOT NULL,
  PRIMARY KEY (game, spec_id)
);

-- Icon URL per spell or item. url is NULL when Blizzard has no media for it, so a missing icon
-- isn't asked for again on every page view.
CREATE TABLE icons (
  game       text        NOT NULL,
  kind       text        NOT NULL,
  id         integer     NOT NULL,
  url        text,
  fetched_at timestamptz NOT NULL,
  PRIMARY KEY (game, kind, id)
);
