import { RateLimiter } from "./limiter";
import { apiHost, apiLocale, namespace, type Game, type Region } from "./wow";

/**
 * Battle.net API client: client-credentials token (cached, refreshed on expiry or a 401),
 * the shared rate limiter, and retries for 429/5xx. Used by the collector only: the website
 * never calls Blizzard.
 */

/**
 * 200 with the body and Blizzard's Last-Modified; 304 when `ifModifiedSince` was given and
 * nothing changed; 404/403 (missing or private) with no body.
 */
export type ApiResult<T> = { status: 200; data: T; lastModified: string | null } | { status: number; data: null; lastModified?: undefined };

export type BlizzardOptions = {
  clientId: string;
  clientSecret: string;
  limiter?: RateLimiter;
  /** Abort a single request after this long. */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
};

const TOKEN_URL = "https://oauth.battle.net/token";

export class BlizzardClient {
  private token: { value: string; expiresAt: number } | null = null;
  private tokenPromise: Promise<string> | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  /** Requests sent (all attempts), for logging. */
  requests = 0;

  constructor(private readonly options: BlizzardOptions) {
    if (!options.clientId || !options.clientSecret) {
      throw new Error("BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET are required");
    }
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  /** GET a Game Data / Profile API path. 404 (and 403 for private profiles) come back as data: null. */
  async get<T>(
    region: Region,
    path: string,
    ns: { kind: "static" | "dynamic" | "profile"; game: Game },
    options: { ifModifiedSince?: string | null } = {},
  ): Promise<ApiResult<T>> {
    const url = new URL(path, apiHost(region));
    url.searchParams.set("namespace", namespace(ns.kind, ns.game, region));
    url.searchParams.set("locale", apiLocale(region));

    let refreshedToken = false;
    for (let attempt = 0; ; attempt++) {
      const token = await this.accessToken();
      await this.options.limiter?.take();
      this.requests++;
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            ...(options.ifModifiedSince ? { "If-Modified-Since": options.ifModifiedSince } : {}),
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        if (attempt < 3) {
          await sleep(backoff(attempt));
          continue;
        }
        throw new Error(`Blizzard API ${url.pathname}: ${(err as Error).message}`);
      }

      if (res.ok) return { status: 200, data: (await res.json()) as T, lastModified: res.headers.get("last-modified") };
      if (res.status === 304) return { status: 304, data: null };
      // Drain the body so the connection can be reused.
      await res.arrayBuffer().catch(() => undefined);

      if (res.status === 401 && !refreshedToken) {
        refreshedToken = true;
        this.token = null;
        continue;
      }
      if (res.status === 429 && attempt < 6) {
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff(attempt));
        continue;
      }
      if (res.status >= 500 && attempt < 3) {
        await sleep(backoff(attempt));
        continue;
      }
      if (res.status === 404 || res.status === 403) return { status: res.status, data: null };
      throw new Error(`Blizzard API ${url.pathname}: HTTP ${res.status}`);
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    this.tokenPromise ??= this.fetchToken().finally(() => {
      this.tokenPromise = null;
    });
    return this.tokenPromise;
  }

  private async fetchToken(): Promise<string> {
    const basic = Buffer.from(`${this.options.clientId}:${this.options.clientSecret}`).toString("base64");
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: "grant_type=client_credentials",
        signal: AbortSignal.timeout(this.timeoutMs),
      }).catch((err: Error) => err);
      if (res instanceof Response && res.ok) {
        const body = (await res.json()) as { access_token: string; expires_in: number };
        this.token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
        this.options.log?.("Blizzard token refreshed");
        return body.access_token;
      }
      const reason = res instanceof Response ? `HTTP ${res.status}` : res.message;
      // Wrong credentials won't fix themselves; anything else gets a few retries.
      if ((res instanceof Response && (res.status === 400 || res.status === 401)) || attempt >= 3) {
        throw new Error(`Battle.net token request failed: ${reason}`);
      }
      await sleep(backoff(attempt));
    }
  }
}

function backoff(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Response shapes (only the fields we read) ─────────────────────────────────────────────

export type Ref = { id: number; name?: string };

/** /profile/wow/character/{realm}/{name}/collections/pets (Retail): the account's pet collection. */
export type CharacterPets = { pets?: { id?: number }[] };

export type SeasonIndex = { seasons: { id: number }[]; current_season?: { id: number } };
export type SeasonDetail = { id: number; season_name?: string | null; season_start_timestamp?: number };

export type LeaderboardIndex = { leaderboards?: { name: string; id?: number }[] };

export type LeaderboardEntry = {
  character: { name: string; id: number; realm: { id: number; slug: string } };
  faction?: { type?: string };
  rank: number;
  rating: number;
  season_match_statistics?: { played?: number; won?: number; lost?: number };
};
export type Leaderboard = { name: string; bracket?: { id: number; type: string }; entries?: LeaderboardEntry[] };

export type RewardIndex = {
  rewards?: {
    bracket: { id: number; type: string };
    achievement: { id: number; name: string };
    rating_cutoff: number;
    faction?: { type?: string };
    specialization?: { id: number; name?: string };
  }[];
};

export type ClassIndex = { classes: Ref[] };
export type SpecIndex = { character_specializations: Ref[] };
export type SpecDetail = { id: number; name: string; playable_class: Ref; role?: { type?: string } };
export type Media = { assets?: { key: string; value: string }[] };
export type RealmIndex = { realms: { id: number; slug: string; name: string }[] };

export type CharacterProfile = {
  id: number;
  name: string;
  faction?: { type?: string };
  race?: { name?: string };
  gender?: { type?: string };
  character_class?: Ref;
  active_spec?: Ref;
  realm?: { id: number; slug: string; name?: string };
  guild?: { name?: string } | null;
  level?: number;
  last_login_timestamp?: number;
  active_title?: { name?: string; display_string?: string };
  equipped_item_level?: number;
  average_item_level?: number;
};

export type SpellTooltip = { spell?: Ref; description?: string | null; cast_time?: string; cooldown?: string };

/** A talent a loadout has picked: `id` is the talent-tree node id. */
export type SelectedTalent = { id: number; rank?: number; tooltip?: { talent?: Ref; spell_tooltip?: SpellTooltip } };

export type CharacterSpecializations = {
  active_specialization?: Ref;
  active_hero_talent_tree?: Ref;
  specializations?: {
    specialization: Ref;
    pvp_talent_slots?: {
      slot_number?: number;
      selected?: { talent?: Ref; spell_tooltip?: SpellTooltip };
    }[];
    loadouts?: {
      is_active?: boolean;
      talent_loadout_code?: string;
      selected_class_talents?: SelectedTalent[];
      selected_spec_talents?: SelectedTalent[];
      selected_hero_talents?: SelectedTalent[];
      selected_hero_talent_tree?: Ref;
    }[];
    /** Classic: the talents picked for this spec (no trees). */
    talents?: { talent?: Ref; spell_tooltip?: SpellTooltip }[];
  }[];
};

export type EquippedItem = {
  item: { id: number };
  slot: { type: string; name?: string };
  name?: string;
  quality?: { type?: string };
  level?: { value?: number };
  enchantments?: { display_string?: string; enchantment_slot?: { type?: string } }[];
  sockets?: { item?: Ref; display_string?: string; socket_type?: { type?: string; name?: string } }[];
  set?: {
    item_set?: Ref;
    display_string?: string;
    effects?: { display_string?: string; required_count?: number; is_active?: boolean }[];
  };
  limit_category?: string;
  spells?: { spell?: Ref; description?: string }[];
  modified_crafting_stat?: unknown[];
  name_description?: { display_string?: string };
  bonus_list?: number[];
  binding?: { name?: string };
  inventory_type?: { name?: string };
  item_subclass?: { name?: string };
  is_subclass_hidden?: boolean;
  armor?: { display?: { display_string?: string } };
  stats?: { display?: { display_string?: string }; is_negated?: boolean; is_equip_bonus?: boolean }[];
  weapon?: { damage?: { display_string?: string }; attack_speed?: { display_string?: string }; dps?: { display_string?: string } };
};
export type CharacterEquipment = { equipped_items?: EquippedItem[] };

export type CharacterMedia = { assets?: { key: string; value: string }[] };

type RatingStat = { rating_bonus?: number; value?: number; rating_normalized?: number };
export type CharacterStatistics = {
  health?: number;
  power?: number;
  power_type?: { name?: string };
  strength?: { effective?: number };
  agility?: { effective?: number };
  intellect?: { effective?: number };
  stamina?: { effective?: number };
  melee_crit?: RatingStat;
  spell_crit?: RatingStat;
  ranged_crit?: RatingStat;
  melee_haste?: RatingStat;
  spell_haste?: RatingStat;
  ranged_haste?: RatingStat;
  mastery?: RatingStat;
  versatility?: number;
  versatility_damage_done_bonus?: number;
  lifesteal?: RatingStat;
  avoidance?: RatingStat;
  speed?: RatingStat;
};

export type TalentTreeIndex = { spec_talent_trees?: { key?: { href?: string }; name?: string }[] };

export type RawTalentRank = {
  rank?: number;
  tooltip?: { talent?: Ref; spell_tooltip?: SpellTooltip };
  choice_of_tooltips?: { talent?: Ref; spell_tooltip?: SpellTooltip }[];
};
export type RawTalentNode = {
  id: number;
  unlocks?: number[];
  node_type?: { type?: string };
  ranks?: RawTalentRank[];
  display_row?: number;
  display_col?: number;
  raw_position_x?: number;
  raw_position_y?: number;
};
export type RawTalentTree = {
  id?: number;
  playable_class?: Ref;
  playable_specialization?: Ref;
  class_talent_nodes?: RawTalentNode[];
  spec_talent_nodes?: RawTalentNode[];
  hero_talent_trees?: { id: number; name?: string; hero_talent_nodes?: RawTalentNode[] }[];
};

export type CharacterAchievements = {
  total_points?: number;
  achievements?: { id?: number; achievement: Ref; completed_timestamp?: number }[];
};

export type CharacterPvpSummary = { honor_level?: number; honorable_kills?: number; brackets?: { href?: string }[] };

export type PvpBracket = {
  rating?: number;
  season_match_statistics?: { played?: number; won?: number; lost?: number };
  weekly_match_statistics?: { played?: number; won?: number; lost?: number };
  specialization?: Ref;
};

type StatisticLine = { id: number; name: string; quantity?: number };
export type AchievementStatistics = {
  categories?: { name: string; statistics?: StatisticLine[]; sub_categories?: { name: string; statistics?: StatisticLine[] }[] }[];
};

export type AchievementDetail = { id: number; name?: string; description?: string; points?: number };

// ── Mythic+ ─────────────────────────────────────────────────────────────────────────────────

export type MythicSeasonIndex = { seasons?: { id: number }[]; current_season?: { id: number } };
export type MythicSeason = { id: number; start_timestamp?: number; periods?: { id: number }[]; season_name?: string | null };
export type ConnectedRealmIndex = { connected_realms?: { href: string }[] };
export type MythicLeaderboardIndex = { current_leaderboards?: { id: number; name: string }[] };
export type MythicRunMember = {
  profile?: { name?: string; id?: number; realm?: { id?: number; slug?: string } };
  faction?: { type?: string };
  specialization?: { id?: number };
};
export type MythicRun = {
  ranking?: number;
  duration?: number;
  completed_timestamp?: number;
  keystone_level?: number;
  members?: MythicRunMember[];
  mythic_rating?: { rating?: number };
};
export type MythicLeaderboard = {
  period?: number;
  period_start_timestamp?: number;
  period_end_timestamp?: number;
  leading_groups?: MythicRun[];
};
export type AchievementIndex = { achievements?: { id: number; name: string }[] };
export type MythicProfileRun = Omit<MythicRun, "members"> & {
  dungeon?: { id?: number };
  is_completed_within_time?: boolean;
  map_rating?: { rating?: number };
  members?: (MythicRunMember & { character?: { id?: number } })[];
};
export type MythicProfileSeason = { character?: { id?: number }; mythic_rating?: { rating?: number }; best_runs?: MythicProfileRun[] };
