import type { Ctx } from "./context";

export async function getState(ctx: Ctx, key: string): Promise<string | null> {
  const [row] = await ctx.sql<{ value: string }[]>`SELECT value FROM collector_state WHERE key = ${key}`;
  return row?.value ?? null;
}

export async function setState(ctx: Ctx, key: string, value: string): Promise<void> {
  await ctx.sql`
    INSERT INTO collector_state (key, value, updated_at) VALUES (${key}, ${value}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`;
}

/**
 * The game-data build a static response came from: "...?namespace=static-12.1.7_71067-us" ->
 * "12.1.7_71067". It changes with every patch, so static data only needs re-reading then.
 */
export function staticVersion(response: unknown): string | null {
  const href = (response as { _links?: { self?: { href?: string } } } | null)?._links?.self?.href ?? "";
  return /namespace=static-(?:classic-)?([^&-]+(?:_[^&-]+)?)-/.exec(href)?.[1] ?? null;
}
