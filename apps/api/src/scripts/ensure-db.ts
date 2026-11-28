import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { openDatabase } from '../db';
import { ensureSchema } from '../db/ensure-schema';

function loadRootEnvIfPresent() {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(import.meta.dir, '../../../../.env'),
  ];
  for (const envPath of candidates) {
    if (!existsSync(envPath)) continue;
    const raw = readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
    break;
  }
}

loadRootEnvIfPresent();
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Define DATABASE_URL en .env o en el entorno');
  process.exit(1);
}

const { db, close } = await openDatabase(url);
try {
  await ensureSchema(db);
  console.log('✅ Esquema GoBuss v2 verificado/creado correctamente');
} finally {
  await close();
}
