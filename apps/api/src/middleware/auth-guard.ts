import type { Context, MiddlewareHandler } from 'hono';
import type { Role } from '@gobuss/shared';
import type { AppDatabase } from '../db/pg';
import type { AuthInstance } from '../auth';
import { verifyUserEligibility } from '../auth';
import type { SeatLockManager } from '../services/seat-locks-types';
import type { RealtimeHub } from '../services/realtime-sse';
import type { EmailQueueService } from '../services/email-queue-types';
import type { PdfGenerator } from '../services/pdf-types';
import type { PaymentGateway } from '../services/payment-gateway';
import type { AppConfig } from '../config/env';
import type { schema } from '../db/pg';

export type AuthUserRecord = typeof schema.user.$inferSelect;

export interface AppDeps {
  db: AppDatabase;
  auth: AuthInstance;
  config: AppConfig;
  locks: SeatLockManager;
  realtime: RealtimeHub;
  emailQueue: EmailQueueService;
  payment: PaymentGateway;
  pdf: PdfGenerator;
  lockBackend?: 'hyperdrive-postgres' | 'redis' | 'memory';
  ssePollIntervalMs?: number;
  sseMaxDurationMs?: number;
}

export interface AppVariables {
  currentUser: AuthUserRecord;
}

export type AppEnv = {
  Variables: AppVariables;
};

export function createAuthMiddleware(
  deps: AppDeps,
  options: { allowMustChangePassword?: boolean } = {}
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const session = await deps.auth.api.getSession({
      headers: c.req.raw.headers,
    });

    if (!session?.user?.id) {
      return c.json({ message: 'No autenticado' }, 401);
    }

    const check = await verifyUserEligibility(deps.db, session.user.id);
    if (!check.ok) {
      return c.json({ message: check.message, code: check.code }, check.status);
    }

    if (check.user.mustChangePassword && !options.allowMustChangePassword) {
      return c.json(
        {
          message: 'Debe cambiar su clave temporal antes de operar',
          code: 'PASSWORD_CHANGE_REQUIRED',
        },
        403
      );
    }

    c.set('currentUser', check.user);
    await next();
  };
}

export function requireRoles(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const u = c.get('currentUser');
    if (!roles.includes(u.role as Role)) {
      return c.json({ message: 'No tienes permiso para acceder a este recurso' }, 403);
    }
    await next();
  };
}

export function ensureCoopAccess(c: Context<AppEnv>, targetRuc: string): Response | null {
  const u = c.get('currentUser');
  if (u.role === 'ADMIN') return null;
  if (u.role === 'COOPERATIVA' && u.cooperativaRuc === targetRuc) return null;
  return c.json({ message: 'Acceso denegado a los recursos de otra cooperativa' }, 403);
}

export function createRateLimitMiddleware(
  locks: SeatLockManager,
  bucket: string,
  maxAttempts: number,
  windowSeconds: number
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ip =
      c.req.header('cf-connecting-ip')?.trim() ||
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      c.req.header('x-real-ip')?.trim() ||
      'local';
    const allowed = await locks.checkRateLimit(`${bucket}:${ip}`, maxAttempts, windowSeconds);
    if (!allowed) {
      return c.json({ message: 'Demasiadas solicitudes. Intenta nuevamente en unos segundos.' }, 429);
    }
    await next();
  };
}
