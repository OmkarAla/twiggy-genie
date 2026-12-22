import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Db = PostgresJsDatabase<typeof schema>;

export function createDb(url: string | undefined = process.env.DATABASE_URL): Db {
  if (!url) throw new Error('DATABASE_URL is not set');
  const client = postgres(url, { prepare: false, max: 5, onnotice: () => {} });
  return drizzle(client, { schema });
}

const g = globalThis as unknown as { __twiggyDb?: Db };

export function getDb(): Db {
  if (!g.__twiggyDb) g.__twiggyDb = createDb();
  return g.__twiggyDb;
}
