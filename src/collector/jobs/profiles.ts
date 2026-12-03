import type { CharacterPets, CharacterProfile } from "@/lib/blizzard";
import { parseFaction, type Game, type Region } from "@/lib/wow";
import { pool, type Ctx } from "../context";

type Candidate = { game: Game; region: Region; id: number; blizzard_id: number; name: string; realm_slug: string; needs_pets: boolean };

/** A profile Blizzard didn't return (hidden, renamed, deleted) is asked for again after this. */
const RETRY_MISSING_DAYS = 30;
/** Mythic+ players get a profile read down to this rank. */
const MPLUS_TOP = 5000;

/**
 * Reads a character's profile once, for what no leaderboard says: race and gender (for the race
 * icon), class for team-bracket players and, on Retail, the account (for alts). Every ranked
 * player is read one time, best rating first (a one-off backfill), then only players new to a
 * board. Never re-read on a timer: the spec is refreshed when someone opens the page.
 * Returns how many were processed.
 */
export async function profileBatch(ctx: Ctx, limit = 200): Promise<number> {
  const candidates = await ctx.sql<Candidate[]>`
    WITH current_seasons AS (
      SELECT game, id FROM seasons WHERE is_current AND game = ANY(${ctx.env.GAMES})
    )
    , wanted AS (
      SELECT c.game, c.region, c.id, c.blizzard_id, c.name, c.realm_slug,
        (c.game = 'retail' AND (c.pets_at IS NULL OR (c.account_key IS NULL AND c.pets_at < now() - make_interval(days => ${RETRY_MISSING_DAYS}))))
          AS needs_pets,
        ((c.class_id IS NULL OR c.race IS NULL)
          AND (c.profile_at IS NULL OR c.profile_at < now() - make_interval(days => ${RETRY_MISSING_DAYS})))
          AS needs_profile
      FROM characters c
      WHERE c.region = ANY(${ctx.env.REGIONS})
    )
    , ranked AS (
      -- Everyone who played in the last 3 days goes first, PvP then Mythic+: the Activity page
      -- counts people by account, so their alts need to be known. Then everyone on a PvP ladder
      -- this season, and the Mythic+ ladder's top 5,000.
      SELECT ev.game, ev.region, ev.character_id, -1 AS rank
      FROM rating_events ev JOIN current_seasons s ON s.game = ev.game AND s.id = ev.season
      WHERE ev.observed_at > now() - interval '72 hours' AND ev.played_delta > 0
      UNION ALL
      SELECT DISTINCT 'retail', mr.region, mr.character_id, 0
      FROM mplus_runs mr
      WHERE mr.completed_at > now() - interval '72 hours' AND 'retail' = ANY(${ctx.env.GAMES})
      UNION ALL
      SELECT e.game, e.region, e.character_id, e.rank
      FROM entries e JOIN current_seasons s ON s.game = e.game AND s.id = e.season
      UNION ALL
      SELECT 'retail', m.region, m.character_id, m.rank
      FROM mplus_ratings m JOIN mplus_seasons ms ON ms.region = m.region AND ms.id = m.season AND ms.is_current
      WHERE m.rank <= ${MPLUS_TOP} AND 'retail' = ANY(${ctx.env.GAMES})
    )
    SELECT c.game, c.region, c.id, c.blizzard_id, c.name, c.realm_slug, c.needs_pets
    FROM wanted c
    JOIN ranked e ON e.game = c.game AND e.region = c.region AND e.character_id = c.id
    WHERE c.needs_pets OR c.needs_profile
    GROUP BY c.game, c.region, c.id, c.blizzard_id, c.name, c.realm_slug, c.needs_pets
    -- The top of every ladder first.
    ORDER BY min(e.rank), c.id
    LIMIT ${limit}`;
  if (!candidates.length) return 0;

  await pool(
    candidates,
    8,
    async (character) => {
      const path = `/profile/wow/character/${encodeURIComponent(character.realm_slug)}/${encodeURIComponent(character.name.toLowerCase())}`;
      let res;
      try {
        await ctx.profileLimiter.take();
        res = await ctx.api.get<CharacterProfile>(character.region, path, { kind: "profile", game: character.game });
      } catch (err) {
        ctx.log(`profile ${character.game}/${character.region} ${character.name}-${character.realm_slug}: ${(err as Error).message}`);
        // Try again tomorrow rather than spinning on a character the API keeps failing on.
        await ctx.sql`
          UPDATE characters SET profile_at = now() WHERE game = ${character.game} AND region = ${character.region} AND id = ${character.id}`;
        return;
      }
      const profile = res.data;
      // A profile for another character id means the name now belongs to someone else.
      if (!profile || profile.id !== character.blizzard_id) {
        await ctx.sql`
          UPDATE characters SET profile_status = ${profile ? 404 : res.status}, profile_at = now(),
            pets_at = CASE WHEN game = 'retail' THEN now() ELSE pets_at END
          WHERE game = ${character.game} AND region = ${character.region} AND id = ${character.id}`;
        return;
      }
      // Only right after the profile confirmed who this name belongs to: the pet collection
      // doesn't say whose it is.
      const accountKey = character.needs_pets ? await readAccountKey(ctx, character, path) : undefined;
      await ctx.sql`
        UPDATE characters SET
          name = ${profile.name},
          class_id = COALESCE(${profile.character_class?.id ?? null}, class_id),
          spec_id = COALESCE(${profile.active_spec?.id ?? null}, spec_id),
          faction = COALESCE(${parseFaction(profile.faction?.type)}, faction),
          race = ${profile.race?.name ?? null},
          gender = ${profile.gender?.type ?? null},
          level = ${profile.level ?? null},
          guild = ${profile.guild?.name ?? null},
          last_login_at = ${profile.last_login_timestamp ? new Date(profile.last_login_timestamp) : null},
          profile_status = 200,
          profile_at = now(),
          account_key = ${accountKey === undefined ? ctx.sql`account_key` : accountKey},
          pets_at = ${accountKey === undefined ? ctx.sql`pets_at` : ctx.sql`now()`},
          updated_at = now()
        WHERE game = ${character.game} AND region = ${character.region} AND id = ${character.id}`;
    },
    ctx.stopping,
  );
  return candidates.length;
}

/**
 * The account a character is on: the oldest pet of its pet collection, which every character of
 * a Battle.net account shares (and no two accounts do). Null when there are no pets or the
 * collection can't be read.
 */
async function readAccountKey(ctx: Ctx, character: Candidate, profilePath: string): Promise<number | null> {
  try {
    await ctx.profileLimiter.take();
    const res = await ctx.api.get<CharacterPets>(character.region, `${profilePath}/collections/pets`, { kind: "profile", game: character.game });
    return accountKey(res.data);
  } catch (err) {
    ctx.log(`pets ${character.region} ${character.name}-${character.realm_slug}: ${(err as Error).message}`);
    return null;
  }
}

export function accountKey(pets: CharacterPets | null): number | null {
  let oldest: number | null = null;
  for (const pet of pets?.pets ?? []) {
    if (typeof pet.id === "number" && pet.id > 0 && (oldest == null || pet.id < oldest)) oldest = pet.id;
  }
  return oldest;
}
