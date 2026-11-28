import { createApp } from './app';
import { createAuth } from './auth';
import { loadConfig } from './config/env';
import { createPostgresDb } from './db/pg';
import { SimulatedPaymentGateway } from './services/payment-gateway';
import { workerPdfGenerator } from './services/pdf-worker';
import { PostgresSeatLockManager } from './services/postgres-seat-locks';
import { RealtimeHub } from './services/realtime-sse';
import { WorkerEmailQueue } from './services/worker-email-queue';

export interface WorkerEnv {
  HYPERDRIVE?: { connectionString: string };
  ASSETS?: { fetch(request: Request): Promise<Response> };
  DATABASE_URL?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  CORS_ORIGIN?: string;
  ED25519_PRIVATE_KEY?: string;
  ED25519_PUBLIC_KEY?: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
  GOOGLE_WALLET_ISSUER_ID?: string;
  GOOGLE_WALLET_CLIENT_EMAIL?: string;
  GOOGLE_WALLET_PRIVATE_KEY?: string;
  APPLE_PASS_TYPE_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_ORG_NAME?: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  props: Record<string, unknown>;
}

function mergeCorsOrigins(configured: string | undefined, requestOrigin: string): string {
  const set = new Set(
    (configured || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  set.add(requestOrigin);
  return Array.from(set).join(',');
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api')) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response('Not Found', { status: 404 });
    }

    const connectionString = env.HYPERDRIVE?.connectionString || env.DATABASE_URL;
    if (!connectionString) {
      return Response.json(
        { message: 'Base de datos no configurada (HYPERDRIVE / DATABASE_URL)' },
        { status: 503 }
      );
    }

    const requestOrigin = url.origin;
    const config = loadConfig({
      ...(env as unknown as Record<string, string | undefined>),
      BETTER_AUTH_URL: env.BETTER_AUTH_URL || requestOrigin,
      CORS_ORIGIN: mergeCorsOrigins(env.CORS_ORIGIN, requestOrigin),
    });

    const { db, close } = createPostgresDb(connectionString, {
      max: 5,
      prepare: false,
    });

    const auth = createAuth(db, config);
    const locks = new PostgresSeatLockManager(db);
    const realtime = new RealtimeHub();
    const emailQueue = new WorkerEmailQueue(config, workerPdfGenerator, (p) => ctx.waitUntil(p));

    const app = createApp({
      db,
      auth,
      config,
      locks,
      realtime,
      emailQueue,
      payment: new SimulatedPaymentGateway(),
      pdf: workerPdfGenerator,
      lockBackend: 'hyperdrive-postgres',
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
      ctx.waitUntil(close().catch(() => {}));
      throw err;
    }
  },
};
