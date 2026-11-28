import { drizzle as drizzlePg } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type AppDatabase = ReturnType<typeof drizzlePg<typeof schema>>;

export interface PostgresDbOptions {
  max?: number;
  prepare?: boolean;
}

export function createPostgresDb(
  url: string,
  options: PostgresDbOptions = {}
): { db: AppDatabase; close: () => Promise<void> } {
  const client = postgres(url, {
    max: options.max ?? 15,
    ...(options.prepare !== undefined ? { prepare: options.prepare } : {}),
  });
  const db = drizzlePg(client, { schema });
  return {
    db,
    close: () => client.end(),
  };
}

export function extractRows<T = Record<string, unknown>>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as T[];
  }
  return [];
}

export { schema };
