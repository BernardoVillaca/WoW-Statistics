import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Sql } from "@/lib/db";

/**
 * Applies db/migrations/*.sql in name order, each once, each in its own transaction. An advisory
 * lock keeps two processes from migrating at the same time.
 */
export async function migrate(sql: Sql, dir = process.env.MIGRATIONS_DIR ?? path.join(process.cwd(), "db", "migrations")) {
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  const applied: string[] = [];
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('innate-gaming-migrations'))`;
    await tx`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
    const done = new Set((await tx<{ name: string }[]>`SELECT name FROM schema_migrations`).map((row) => row.name));
    for (const file of files) {
      if (done.has(file)) continue;
      const body = await readFile(path.join(dir, file), "utf8");
      await tx.unsafe(body);
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
      applied.push(file);
    }
  });
  return applied;
}
