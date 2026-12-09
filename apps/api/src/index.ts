import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import Redis from 'ioredis';
import { loadConfig } from './config/env';
import { openDatabase } from './db';
import { ensureSchema } from './db/ensure-schema';
import { seedQaData } from './db/seed-qa';
import { bootstrapAdminIfEnabled, createAuth } from './auth';
import { MemorySeatLockManager, RedisSeatLockManager, type SeatLockManager } from './services/seat-locks';
import { RealtimeHub } from './services/realtime-sse';
import { BullMqEmailQueue, MemoryEmailQueue, type EmailQueueService } from './services/email-queue';
import { SimulatedPaymentGateway } from './services/payment-gateway';
import { typstPdfGenerator } from './services/pdf-typst';
import { createApp } from './app';
import { resolveBunClientIp } from './utils/client-ip';

function loadRootEnvIfPresent() {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(import.meta.dir, '../../../.env'),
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

async function main() {
  loadRootEnvIfPresent();
  const config = loadConfig();
  const { db, close } = await openDatabase(config.databaseUrl);
  await ensureSchema(db);

  const auth = createAuth(db, config);
  await bootstrapAdminIfEnabled(db, auth, config);

  if (process.env.AUTO_SEED_QA === 'true') {
    await seedQaData(db, auth, config, config.databaseUrl.startsWith('pglite://'));
    console.log('✅ Datos semilla QA verificados en base de datos');
  }

  let locks: SeatLockManager;
  let realtime: RealtimeHub;
  let emailQueue: EmailQueueService;

  if (config.redisUrl) {
    const redisMain = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
    const redisPub = new Redis(config.redisUrl);
    const redisSub = new Redis(config.redisUrl);
    locks = new RedisSeatLockManager(redisMain);
    realtime = new RealtimeHub(redisPub, redisSub);
    emailQueue = new BullMqEmailQueue(new Redis(config.redisUrl, { maxRetriesPerRequest: null }), config);
  } else {
    console.warn('[GoBuss] REDIS_URL no definido: usando lock manager y cola en memoria');
    locks = new MemorySeatLockManager();
    realtime = new RealtimeHub();
    emailQueue = new MemoryEmailQueue(config);
  }

  let server: ReturnType<typeof Bun.serve> | undefined;
  const app = createApp({
    resolveClientIp: (req) => resolveBunClientIp(server?.requestIP(req)?.address, req.headers),
    db,
    auth,
    config,
    locks,
    realtime,
    emailQueue,
    payment: new SimulatedPaymentGateway(),
    pdf: typstPdfGenerator,
    lockBackend: config.redisUrl ? 'redis' : 'memory',
  });

  console.log(`🚌 GoBuss v2 API escuchando en http://0.0.0.0:${config.port}`);
  server = Bun.serve({
    port: config.port,
    fetch: app.fetch,
    idleTimeout: 120,
  });

  const shutdown = async () => {
    server?.stop(true);
    await realtime.close().catch(() => {});
    await emailQueue.close().catch(() => {});
    await locks.close().catch(() => {});
    await close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Error fatal al iniciar GoBuss v2 API:', err);
  process.exit(1);
});
