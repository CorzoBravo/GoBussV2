import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { CambiarClaveInicialSchema, RegisterPasajeroSchema } from '@gobuss/shared';
import { schema } from '../db/pg';
import { createFieldCrypto } from '../services/field-crypto';
import { createAuthMiddleware, createRateLimitMiddleware, type AppDeps, type AppEnv } from '../middleware/auth-guard';

/** Intentos de inicio de sesión por cuenta en la ventana (cuenta bloqueada temporalmente al excederlos). */
export const LOGIN_MAX_ATTEMPTS = 8;
export const LOGIN_WINDOW_SECONDS = 15 * 60;

export function buildAuthAccountRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const authRateLimit = createRateLimitMiddleware(deps, 'auth', 30, 60);

  // Registro público de pasajero con Better Auth + rol USUARIO
  app.post('/registro/pasajero', authRateLimit, async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = RegisterPasajeroSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);
    }

    const { cedula, nombres, email, celular, password } = parsed.data;

    const existingUsername = await deps.db.query.user.findFirst({
      where: eq(schema.user.username, cedula),
    });
    if (existingUsername) {
      return c.json({ message: 'La cédula ya está registrada' }, 409);
    }

    const existingEmail = await deps.db.query.user.findFirst({
      where: eq(schema.user.email, email.toLowerCase()),
    });
    if (existingEmail) {
      return c.json({ message: 'El correo ya está registrado' }, 409);
    }

    const createdRes = await deps.auth.api.signUpEmail({
      asResponse: true,
      headers: c.req.raw.headers,
      body: {
        email: email.toLowerCase(),
        password,
        name: nombres,
        username: cedula,
      },
    });

    if (!createdRes.ok) {
      const errBody = await createdRes.json().catch(() => ({ message: 'No se pudo registrar el usuario' }));
      return c.json(errBody, 400);
    }

    const payload = (await createdRes.json()) as { user?: { id: string } };
    if (payload.user?.id) {
      await deps.db
        .update(schema.user)
        .set({
          role: 'USUARIO',
          cedula,
          celular: await createFieldCrypto(deps.config.dataEncryptionKey).encrypt(celular),
          mustChangePassword: false,
        })
        .where(eq(schema.user.id, payload.user.id));
    }

    // Reenviar cookies de sesión generadas por Better Auth
    const headers = new Headers();
    const setCookie = createdRes.headers.get('set-cookie');
    if (setCookie) headers.set('set-cookie', setCookie);
    headers.set('content-type', 'application/json');

    return new Response(
      JSON.stringify({
        ok: true,
        user: {
          id: payload.user?.id,
          username: cedula,
          name: nombres,
          email: email.toLowerCase(),
          role: 'USUARIO',
          cedula,
        },
      }),
      { status: 201, headers }
    );
  });

  // Obtener perfil efectivo autenticado (incluso si mustChangePassword=true)
  app.get('/cuenta/perfil', createAuthMiddleware(deps, { allowMustChangePassword: true }), async (c) => {
    const u = c.get('currentUser');
    return c.json({
      id: u.id,
      username: u.username,
      name: u.name,
      email: u.email,
      role: u.role,
      cedula: u.cedula,
      cooperativaRuc: u.cooperativaRuc,
      mustChangePassword: u.mustChangePassword,
      temporaryUntil: u.temporaryUntil,
    });
  });

  // Cambio obligatorio de clave temporal para conductores
  app.post(
    '/cuenta/cambiar-clave-inicial',
    createAuthMiddleware(deps, { allowMustChangePassword: true }),
    async (c) => {
      const u = c.get('currentUser');
      const raw = await c.req.json().catch(() => null);
      const parsed = CambiarClaveInicialSchema.safeParse(raw);
      if (!parsed.success) {
        return c.json({ message: parsed.error.issues[0]?.message || 'Clave inválida' }, 400);
      }

      if (parsed.data.nuevaClave === parsed.data.claveActual || parsed.data.nuevaClave === u.username) {
        return c.json({ message: 'La nueva clave debe ser distinta a la temporal y a tu usuario' }, 400);
      }

      const changeRes = await deps.auth.api.changePassword({
        asResponse: true,
        headers: c.req.raw.headers,
        body: {
          currentPassword: parsed.data.claveActual,
          newPassword: parsed.data.nuevaClave,
          revokeOtherSessions: true,
        },
      });

      if (!changeRes.ok) {
        return c.json({ message: 'La clave temporal actual es incorrecta' }, 401);
      }

      await deps.db
        .update(schema.user)
        .set({
          mustChangePassword: false,
          temporaryUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(schema.user.id, u.id));

      const headers = new Headers({ 'content-type': 'application/json' });
      const setCookie = changeRes.headers.get('set-cookie');
      if (setCookie) headers.set('set-cookie', setCookie);

      return new Response(
        JSON.stringify({ ok: true, message: 'Clave actualizada correctamente' }),
        { status: 200, headers }
      );
    }
  );

  // Better Auth endpoint handler (sign-in/username, sign-out, get-session, etc.)
  app.use('/auth/*', authRateLimit);
  // Límite de intentos por cuenta (además del límite por IP): frena fuerza bruta distribuida
  app.use('/auth/sign-in/*', async (c, next) => {
    if (c.req.method !== 'POST') return next();
    const body = (await c.req.raw.clone().json().catch(() => null)) as
      | { username?: unknown; email?: unknown }
      | null;
    const ident = String(body?.username ?? body?.email ?? '').trim().toLowerCase().slice(0, 100);
    if (!ident) return next();
    const allowed = await deps.locks.checkRateLimit(`login-account:${ident}`, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS);
    if (!allowed) {
      return c.json(
        { message: 'Demasiados intentos para esta cuenta. Espera unos minutos e inténtalo de nuevo.' },
        429
      );
    }
    return next();
  });
  app.all('/auth/sign-up/*', (c) =>
    c.json(
      {
        message: 'Registro directo deshabilitado. Utiliza /api/registro/pasajero.',
      },
      403
    )
  );
  app.all('/auth/*', (c) => deps.auth.handler(c.req.raw));

  return app;
}
