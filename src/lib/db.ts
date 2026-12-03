import postgres from "postgres";

export type Sql = postgres.Sql;

/**
 * Postgres connection pool. int8 columns (character ids, counts, sums) come back as numbers:
 * every value we store fits comfortably below 2^53.
 *
 * `prepare: false` for the collector: its bulk inserts have a different number of rows (so a
 * different statement text) for nearly every board, and caching each one as a prepared
 * statement grows memory without bound on both sides of the connection.
 */
export function createSql(url: string, options: { max?: number; prepare?: boolean } = {}): Sql {
  return postgres(url, {
    max: options.max ?? 10,
    prepare: options.prepare ?? true,
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => undefined,
    transform: { undefined: null },
    types: {
      bigint: {
        to: 20,
        from: [20],
        serialize: (value: number | bigint) => value.toString(),
        parse: (value: string) => Number(value),
      },
    },
  });
}
