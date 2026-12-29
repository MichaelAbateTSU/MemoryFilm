import postgres from 'postgres';

export type Sql = postgres.Sql<{ bigint: number }>;
export type Tx = postgres.TransactionSql<{ bigint: number }>;
export type Db = Sql | Tx;

export function connect(url: string, options: { max?: number } = {}): Sql {
  return postgres(url, {
    max: options.max ?? 10,
    idle_timeout: 30,
    // Supabase's transaction pooler does not support prepared statements.
    prepare: !url.includes(':6543'),
    onnotice: () => undefined,
    types: { bigint: { to: 20, from: [20], serialize: (n: number) => String(n), parse: (s: string) => Number(s) } },
  }) as unknown as Sql;
}

/** postgres.js types jsonb input narrowly; everything stored here is already validated JSON. */
export const json = (sql: Db, value: unknown) => (sql as Sql).json(value as postgres.JSONValue);
