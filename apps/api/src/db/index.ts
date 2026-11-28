import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { PGlite } from '@electric-sql/pglite';
import {
  type AppDatabase,
  type PostgresDbOptions,
  createPostgresDb,
  extractRows,
  schema,
} from './pg';

export { type AppDatabase, type PostgresDbOptions, createPostgresDb, extractRows, schema };

export function createPgliteDb(pglite: PGlite): AppDatabase {
  // Drizzle PGlite y PostgresJs comparten exactamente la misma API de consultas SQL/PostgreSQL
  return drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
}

export async function openDatabase(url: string): Promise<{ db: AppDatabase; close: () => Promise<void> }> {
  if (url.startsWith('pglite://')) {
    const rawPath = url.slice('pglite://'.length) || './.data/pgdata';
    const dataDir = path.resolve(rawPath);
    mkdirSync(path.dirname(dataDir), { recursive: true });
    const pg = new PGlite(dataDir);
    await pg.waitReady;
    return {
      db: createPgliteDb(pg),
      close: () => pg.close(),
    };
  }
  return createPostgresDb(url);
}
