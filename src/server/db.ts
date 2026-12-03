import "server-only";
import { createSql, type Sql } from "@/lib/db";

const globalForDb = globalThis as unknown as { __innateSql?: Sql };

/** The web app's pool, created on first use (never at build time) and reused across hot reloads. */
export function db(): Sql {
  if (!globalForDb.__innateSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    globalForDb.__innateSql = createSql(url, { max: 10 });
  }
  return globalForDb.__innateSql;
}
