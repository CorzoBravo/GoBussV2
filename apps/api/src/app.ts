import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import type { AppDeps, AppEnv } from './middleware/auth-guard';
import { buildAuthAccountRoutes } from './routes/auth-account';
import { buildCooperativasRoutes } from './routes/cooperativas';
import { buildOperacionRoutes } from './routes/operacion';
import { buildRutasHorariosRoutes } from './routes/rutas-horarios';
import { buildBoletosAbordajeRoutes } from './routes/boletos-abordaje';
import { buildUbicacionRoutes } from './routes/ubicacion';

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use(
    '/api/*',
    secureHeaders({
      referrerPolicy: 'strict-origin-when-cross-origin',
      crossOriginResourcePolicy: 'same-origin',
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    })
  );

  app.use(
    '/api/*',
    cors({
      origin: (origin) => {
        if (!origin) return '';
        return deps.config.corsOrigins.includes(origin) ? origin : '';
      },
      allowHeaders: ['Content-Type', 'Authorization'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      credentials: true,
    })
  );

  app.get('/api/health', async (c) => {
    const dbOk = await deps.locks.ping().catch(() => false);
    const backend = deps.lockBackend ?? 'memory';
    return c.json({
      status: dbOk ? 'ok' : 'degraded',
      version: '2.0.0',
      database: dbOk ? 'connected' : 'unreachable',
      storageBackend: backend,
      publicKeyHex: deps.config.ed25519PublicKey,
    });
  });

  const api = new Hono<AppEnv>();
  api.route('/', buildAuthAccountRoutes(deps));
  api.route('/', buildCooperativasRoutes(deps));
  api.route('/', buildOperacionRoutes(deps));
  api.route('/', buildRutasHorariosRoutes(deps));
  api.route('/', buildBoletosAbordajeRoutes(deps));
  api.route('/', buildUbicacionRoutes(deps));

  app.route('/api', api);

  app.onError((err, c) => {
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'api_unhandled_error',
        method: c.req.method,
        path: c.req.path,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      })
    );
    return c.json({ message: 'Error interno del servidor' }, 500);
  });

  return app;
}
