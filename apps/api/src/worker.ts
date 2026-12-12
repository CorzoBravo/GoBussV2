import { lte } from 'drizzle-orm';
import { createApp } from './app';
import { createAuth } from './auth';
import { loadConfig } from './config/env';
import { createPostgresDb, schema } from './db/pg';
import { SeatRoomDO } from './durable/seat-room-do';
import { DurableSeatLockManager, type SeatRoomNamespace } from './services/durable-seat-locks';
import { createEdgeCache } from './services/edge-cache';
import { SimulatedPaymentGateway } from './services/payment-gateway';
import { workerPdfGenerator } from './services/pdf-worker';
import { PostgresSeatLockManager } from './services/postgres-seat-locks';
import { RealtimeHub } from './services/realtime-sse';
import { WorkerEmailQueue } from './services/worker-email-queue';

export { SeatRoomDO };

export interface WorkerEnv extends Env {
  DATABASE_URL?: string;
  ED25519_PUBLIC_KEY?: string;
  DATA_ENCRYPTION_KEY?: string;
  BREVO_API_KEY?: string;
  ADMIN_ALLOWED_EMAILS?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  GOOGLE_WALLET_ISSUER_ID?: string;
  GOOGLE_WALLET_CLIENT_EMAIL?: string;
  GOOGLE_WALLET_PRIVATE_KEY?: string;
  APPLE_PASS_TYPE_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_ORG_NAME?: string;
}

function isLocalOrigin(origin: string): boolean {
  return origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:');
}

function mergeCorsOrigins(configured: string | undefined, requestOrigin: string): string {
  const list = (configured || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const set = new Set(list);
  if (set.size === 0 || isLocalOrigin(requestOrigin)) {
    set.add(requestOrigin);
  }
  return Array.from(set).join(',');
}

function extractStringEnv(env: WorkerEnv): Record<string, string | undefined> {
  return {
    DATABASE_URL: env.DATABASE_URL,
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: env.BETTER_AUTH_URL,
    CORS_ORIGIN: env.CORS_ORIGIN,
    ED25519_PRIVATE_KEY: env.ED25519_PRIVATE_KEY,
    ED25519_PUBLIC_KEY: env.ED25519_PUBLIC_KEY,
    DATA_ENCRYPTION_KEY: env.DATA_ENCRYPTION_KEY,
    BREVO_API_KEY: env.BREVO_API_KEY,
    BREVO_SENDER_EMAIL: env.BREVO_SENDER_EMAIL,
    BREVO_SENDER_NAME: env.BREVO_SENDER_NAME,
    ADMIN_ALLOWED_EMAILS: env.ADMIN_ALLOWED_EMAILS,
    CF_ACCESS_TEAM_DOMAIN: env.CF_ACCESS_TEAM_DOMAIN,
    CF_ACCESS_AUD: env.CF_ACCESS_AUD,
    GOOGLE_WALLET_ISSUER_ID: env.GOOGLE_WALLET_ISSUER_ID,
    GOOGLE_WALLET_CLIENT_EMAIL: env.GOOGLE_WALLET_CLIENT_EMAIL,
    GOOGLE_WALLET_PRIVATE_KEY: env.GOOGLE_WALLET_PRIVATE_KEY,
    APPLE_PASS_TYPE_ID: env.APPLE_PASS_TYPE_ID,
    APPLE_TEAM_ID: env.APPLE_TEAM_ID,
    APPLE_ORG_NAME: env.APPLE_ORG_NAME,
  };
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api')) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response('Not Found', { status: 404 });
    }

    const connectionString = env.HYPERDRIVE?.connectionString || env.DATABASE_URL;
    if (!connectionString) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'worker_missing_database_config',
          path: url.pathname,
        })
      );
      return Response.json(
        { message: 'Base de datos no configurada (HYPERDRIVE / DATABASE_URL)' },
        { status: 503 }
      );
    }

    const requestOrigin = url.origin;
    const config = loadConfig(
      {
        ...extractStringEnv(env),
        BETTER_AUTH_URL: env.BETTER_AUTH_URL || requestOrigin,
        CORS_ORIGIN: mergeCorsOrigins(env.CORS_ORIGIN, requestOrigin),
      },
      { requirePersistentSigningKey: true }
    );

    const { db, close } = createPostgresDb(connectionString, {
      max: 5,
      prepare: false,
    });

    const auth = createAuth(db, config, { waitUntil: (p) => ctx.waitUntil(p) });
    const pgLocks = new PostgresSeatLockManager(db);
    const locks = env.SEAT_ROOM
      ? new DurableSeatLockManager(env.SEAT_ROOM as unknown as SeatRoomNamespace, pgLocks)
      : pgLocks;
    const realtime = new RealtimeHub();
    const emailQueue = new WorkerEmailQueue(config, workerPdfGenerator, db, (p) => ctx.waitUntil(p));
    const edgeCache = createEdgeCache(requestOrigin);

    const app = createApp({
      db,
      auth,
      config,
      locks,
      realtime,
      emailQueue,
      edgeCache,
      payment: new SimulatedPaymentGateway(),
      pdf: workerPdfGenerator,
      lockBackend: env.SEAT_ROOM ? 'durable-objects' : 'hyperdrive-postgres',
      ssePollIntervalMs: 4000,
      sseMaxDurationMs: 20_000,
    });

    try {
      const res = await app.fetch(request, env, ctx);
      const isSse = (res.headers.get('content-type') || '').includes('text/event-stream');

      if (isSse && res.body) {
        const reader = res.body.getReader();
        const wrappedBody = new ReadableStream<Uint8Array>({
          async pull(controller) {
            try {
              const { done, value } = await reader.read();
              if (done) {
                controller.close();
                ctx.waitUntil(close().catch(() => {}));
                return;
              }
              controller.enqueue(value);
            } catch (err) {
              controller.error(err);
              ctx.waitUntil(close().catch(() => {}));
            }
          },
          async cancel(reason) {
            await reader.cancel(reason).catch(() => {});
            ctx.waitUntil(close().catch(() => {}));
          },
        });
        return new Response(wrappedBody, {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        });
      }

      ctx.waitUntil(close().catch(() => {}));
      return res;
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'worker_unhandled_error',
          method: request.method,
          path: url.pathname,
          error: err instanceof Error ? err.message : String(err),
          stack: err instanceof Error ? err.stack : undefined,
        })
      );
      ctx.waitUntil(close().catch(() => {}));
      throw err;
    }
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    const connectionString = env.HYPERDRIVE?.connectionString || env.DATABASE_URL;
    if (!connectionString) return;

    const config = loadConfig(extractStringEnv(env), { requirePersistentSigningKey: true });
    const { db, close } = createPostgresDb(connectionString, {
      max: 2,
      prepare: false,
    });

    try {
      const now = new Date();
      await db.delete(schema.seatLocks).where(lte(schema.seatLocks.expiresAt, now));
      await db.delete(schema.rateLimits).where(lte(schema.rateLimits.expiresAt, now));
      await db.delete(schema.session).where(lte(schema.session.expiresAt, now));
      await db.delete(schema.verification).where(lte(schema.verification.expiresAt, now));
      await db
        .delete(schema.comprasGeoAuditoria)
        .where(lte(schema.comprasGeoAuditoria.createdAt, new Date(Date.now() - 180 * 86400_000)));

      const emailQueue = new WorkerEmailQueue(config, workerPdfGenerator, db, (p) => ctx.waitUntil(p));
      const emailResult = await emailQueue.processPendingRetries(10);

      console.log(
        JSON.stringify({
          level: 'info',
          event: 'cron_maintenance_completed',
          emailResult,
        })
      );
    } finally {
      ctx.waitUntil(close().catch(() => {}));
    }
  },
} satisfies ExportedHandler<WorkerEnv>;
