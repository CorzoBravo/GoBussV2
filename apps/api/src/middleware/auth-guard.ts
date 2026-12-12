import type { Context, MiddlewareHandler } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { Role } from '@gobuss/shared';
import { schema, type AppDatabase } from '../db/pg';
import type { AuthInstance } from '../auth';
import { verifyUserEligibility } from '../auth';
import type { SeatLockManager } from '../services/seat-locks-types';
import type { RealtimeHub } from '../services/realtime-sse';
import type { EmailQueueService } from '../services/email-queue-types';
import type { PdfGenerator } from '../services/pdf-types';
import type { PaymentGateway } from '../services/payment-gateway';
import type { EdgeCacheService } from '../services/edge-cache';
import type { FetchLike } from '../services/external-data';
import type { RequestGeo } from '../services/geo-risk';
import type { AppConfig } from '../config/env';
import { resolveCloudflareClientIp } from '../utils/client-ip';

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
  edgeCache?: EdgeCacheService;
  resolveGeo?: (req: Request) => RequestGeo;
  /** IP confiable del cliente para límites de tasa; por defecto `CF-Connecting-IP`. */
  resolveClientIp?: (req: Request) => string;
  fetchExternal?: FetchLike;
  lockBackend?: 'durable-objects' | 'hyperdrive-postgres' | 'redis' | 'memory';
  ssePollIntervalMs?: number;
  sseMaxDurationMs?: number;
}

export interface AppVariables {
  currentUser: AuthUserRecord;
  verifiedAccessEmail?: string;
}

export type AppEnv = {
  Variables: AppVariables;
};

interface CachedJwks {
  fetchedAt: number;
  keys: JsonWebKey[];
}

const jwksCache = new Map<string, CachedJwks>();

function decodeBase64Url(input: string): Uint8Array {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm.padEnd(Math.ceil(norm.length / 4) * 4, '=');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function fetchAccessJwks(domain: string): Promise<JsonWebKey[]> {
  const now = Date.now();
  const cached = jwksCache.get(domain);
  if (cached && now - cached.fetchedAt < 300_000) {
    return cached.keys;
  }
  const res = await fetch(`https://${domain}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) {
    throw new Error(`No se pudo consultar JWKS de Cloudflare Access (${res.status})`);
  }
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(domain, { fetchedAt: now, keys });
  return keys;
}

export async function verifyCloudflareAccessJwt(
  token: string,
  teamDomain: string,
  expectedAud: string
): Promise<{ ok: true; email: string } | { ok: false; message: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, message: 'Token de Cloudflare Access malformado' };
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { kid?: string; alg?: string };
  let payload: { aud?: string | string[]; iss?: string; exp?: number; email?: string };

  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(headerB64)));
    payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(payloadB64)));
  } catch {
    return { ok: false, message: 'No se pudo decodificar el token de Cloudflare Access' };
  }

  if (header.alg !== 'RS256') {
    return { ok: false, message: 'Algoritmo JWT no soportado para Cloudflare Access' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    return { ok: false, message: 'Token de Cloudflare Access expirado' };
  }

  const expectedIss = `https://${teamDomain}`;
  if (payload.iss !== expectedIss) {
    return { ok: false, message: 'Emisor de Cloudflare Access inválido' };
  }

  const audList = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
  if (!audList.includes(expectedAud)) {
    return { ok: false, message: 'Audiencia de Cloudflare Access inválida' };
  }

  const keys = await fetchAccessJwks(teamDomain);
  const candidates = header.kid
    ? keys.filter((k) => (k as { kid?: string }).kid === header.kid)
    : keys;
  const sigBytes = decodeBase64Url(sigB64);
  const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);

  let verified = false;
  for (const jwk of candidates) {
    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      if (await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sigBytes as BufferSource, signedData as BufferSource)) {
        verified = true;
        break;
      }
    } catch {
      // probar siguiente clave
    }
  }

  if (!verified || !payload.email) {
    return { ok: false, message: 'Firma o correo de Cloudflare Access inválido' };
  }

  return { ok: true, email: payload.email.trim().toLowerCase() };
}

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

    const role = check.user.role as Role;
    let effectiveEmail = check.user.email.trim().toLowerCase();

    // Si Cloudflare Access está configurado, validamos el JWT firmado en el header
    if (
      (role === 'ADMIN' || role === 'COOPERATIVA') &&
      deps.config.cfAccessTeamDomain &&
      deps.config.cfAccessAud
    ) {
      const jwt = c.req.header('cf-access-jwt-assertion')?.trim();
      if (!jwt) {
        return c.json(
          { message: 'Acceso restringido: se requiere verificación de Cloudflare Access' },
          403
        );
      }
      const cfRes = await verifyCloudflareAccessJwt(
        jwt,
        deps.config.cfAccessTeamDomain,
        deps.config.cfAccessAud
      ).catch((err) => ({ ok: false as const, message: String(err) }));
      if (!cfRes.ok) {
        return c.json({ message: cfRes.message }, 403);
      }
      effectiveEmail = cfRes.email;
      c.set('verifiedAccessEmail', cfRes.email);
    }

    if (role === 'ADMIN' && deps.config.adminAllowedEmails.length > 0) {
      if (!deps.config.adminAllowedEmails.includes(effectiveEmail)) {
        return c.json(
          { message: 'Tu correo no está autorizado para acceder al rol administrativo' },
          403
        );
      }
    }

    if (role === 'COOPERATIVA' && check.user.cooperativaRuc) {
      const allowedRows = await deps.db
        .select({ email: schema.cooperativaAccesosCorreo.email })
        .from(schema.cooperativaAccesosCorreo)
        .where(
          and(
            eq(schema.cooperativaAccesosCorreo.cooperativaRuc, check.user.cooperativaRuc),
            eq(schema.cooperativaAccesosCorreo.activo, true)
          )
        );
      if (allowedRows.length > 0) {
        const allowedSet = new Set(allowedRows.map((r) => r.email.trim().toLowerCase()));
        if (!allowedSet.has(effectiveEmail)) {
          return c.json(
            { message: 'Tu correo no está autorizado para operar esta cooperativa' },
            403
          );
        }
      }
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

export function getClientIp(deps: Pick<AppDeps, 'resolveClientIp'>, req: Request): string {
  return deps.resolveClientIp ? deps.resolveClientIp(req) : resolveCloudflareClientIp(req.headers);
}

export function createRateLimitMiddleware(
  deps: Pick<AppDeps, 'locks' | 'resolveClientIp'>,
  bucket: string,
  maxAttempts: number,
  windowSeconds: number
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ip = getClientIp(deps, c.req.raw);
    const allowed = await deps.locks.checkRateLimit(`${bucket}:${ip}`, maxAttempts, windowSeconds);
    if (!allowed) {
      return c.json({ message: 'Demasiadas solicitudes. Intenta nuevamente en unos segundos.' }, 429);
    }
    await next();
  };
}
