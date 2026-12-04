import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { username } from 'better-auth/plugins/username';
import { admin } from 'better-auth/plugins/admin';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/pg';
import { schema } from '../db/pg';
import type { AppConfig } from '../config/env';

export function createAuth(db: AppDatabase, config: AppConfig) {
  return betterAuth({
    baseURL: config.betterAuthUrl,
    basePath: '/api/auth',
    secret: config.betterAuthSecret,
    trustedOrigins: config.corsOrigins,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 72,
    },
    user: {
      additionalFields: {
        cooperativaRuc: { type: 'string', required: false, input: false },
        cedula: { type: 'string', required: false, input: false },
        celular: { type: 'string', required: false, input: false },
        mustChangePassword: { type: 'boolean', required: false, defaultValue: false, input: false },
        temporaryUntil: { type: 'date', required: false, input: false },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 días
      updateAge: 60 * 60 * 24, // rotación diaria
      cookieCache: {
        enabled: false, // Garantiza validación de estado/ban/clave temporal en cada petición
      },
    },
    advanced: {
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.betterAuthUrl.startsWith('https://'),
      },
    },
    plugins: [
      username(),
      admin({
        defaultRole: 'USUARIO',
        adminRoles: ['ADMIN'],
      }),
    ],
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;

export async function bootstrapAdminIfEnabled(
  db: AppDatabase,
  auth: AuthInstance,
  config: AppConfig
): Promise<void> {
  if (!config.bootstrapAdmin) return;
  if (!config.adminPassword || config.adminPassword.length < 12) {
    throw new Error('GOBUSS_ADMIN_PASSWORD requiere al menos 12 caracteres cuando GOBUSS_BOOTSTRAP_ADMIN=true');
  }

  const existing = await db.query.user.findFirst({
    where: eq(schema.user.username, 'admin'),
  });
  if (existing) return;

  const created = await auth.api.signUpEmail({
    body: {
      email: 'admin@interno.gobuss.ec',
      password: config.adminPassword,
      name: 'Administrador General',
      username: 'admin',
    },
  });

  if (created?.user?.id) {
    await db
      .update(schema.user)
      .set({ role: 'ADMIN', cedula: 'admin' })
      .where(eq(schema.user.id, created.user.id));
  }
}

export async function verifyUserEligibility(
  db: AppDatabase,
  userId: string
): Promise<{ ok: true; user: typeof schema.user.$inferSelect } | { ok: false; status: 401 | 403; message: string; code?: string }> {
  const found = await db.query.user.findFirst({
    where: eq(schema.user.id, userId),
  });
  if (!found) {
    return { ok: false, status: 401, message: 'Sesión inválida' };
  }
  if (found.banned) {
    return { ok: false, status: 403, message: found.banReason || 'Cuenta suspendida o inactiva' };
  }
  if (found.temporaryUntil && found.temporaryUntil.getTime() <= Date.now()) {
    return { ok: false, status: 403, message: 'La clave temporal caducó', code: 'TEMPORARY_EXPIRED' };
  }
  if (found.role === 'COOPERATIVA' && found.cooperativaRuc) {
    const coop = await db.query.cooperativas.findFirst({
      where: eq(schema.cooperativas.ruc, found.cooperativaRuc),
    });
    if (!coop || !coop.activo) {
      return { ok: false, status: 403, message: 'Cuenta de cooperativa inactiva' };
    }
    if (coop.estado === 'PENDIENTE') {
      return { ok: false, status: 403, message: 'La cuenta de su cooperativa está PENDIENTE de aprobación' };
    }
    if (coop.estado !== 'APROBADA') {
      return { ok: false, status: 403, message: 'La solicitud de su cooperativa fue RECHAZADA' };
    }
  }
  return { ok: true, user: found };
}
