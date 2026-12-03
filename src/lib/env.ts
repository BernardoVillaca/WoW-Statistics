import { z } from "zod";
import { GAMES, REGIONS } from "./wow";

const list = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .transform((raw) => raw.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean))
    .pipe(z.array(z.enum(values)).min(1));

const shared = {
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  BLIZZARD_CLIENT_ID: z.string().min(1, "BLIZZARD_CLIENT_ID is required"),
  BLIZZARD_CLIENT_SECRET: z.string().min(1, "BLIZZARD_CLIENT_SECRET is required"),
};

const collectorSchema = z.object({
  ...shared,
  GAMES: list(GAMES).default(["retail", "classic"]),
  REGIONS: list(REGIONS).default(["us", "eu"]),
  /** How often every current-season leaderboard is re-read. */
  BOARD_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(10),
  /** Finished seasons to keep a final copy of. */
  PAST_SEASONS: z.coerce.number().int().min(0).max(20).default(3),
  /** Rating changes older than this are deleted. */
  EVENT_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(45),
  API_MAX_PER_SECOND: z.coerce.number().min(1).max(100).default(40),
  /**
   * Profile reads (once per player whose class no spec board tells us) are paced on their own,
   * so a first-run backfill can't use up the hourly quota and stall the 10-minute refresh.
   */
  PROFILE_PER_SECOND: z.coerce.number().min(0.5).max(50).default(6),
  /**
   * Character snapshots (gear, talents, ratings...) for pages people open: ~15 requests each.
   * 4,500/hour is ~300 snapshots an hour; a page only asks again after a day.
   */
  SNAPSHOT_PER_HOUR: z.coerce.number().int().min(100).max(20_000).default(4500),
  /** Leave room under Blizzard's 36,000/hour for the web app's profile lookups. */
  API_MAX_PER_HOUR: z.coerce.number().int().min(100).max(36_000).default(30_000),
  READY_FILE: z.string().default("/tmp/collector-ready"),
});

export type CollectorEnv = z.infer<typeof collectorSchema>;

export function collectorEnv(source: NodeJS.ProcessEnv = process.env): CollectorEnv {
  return parse(collectorSchema, source);
}

function parse<S extends z.ZodType>(schema: S, source: NodeJS.ProcessEnv): z.infer<S> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid environment: ${problems}`);
  }
  return result.data;
}
