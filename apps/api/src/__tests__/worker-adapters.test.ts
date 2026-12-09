import { describe, expect, test } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { generateSigningKeyPair, signTicketPayload } from '@gobuss/shared';
import { createApp } from '../app';
import { createAuth } from '../auth';
import { loadConfig } from '../config/env';
import { createPgliteDb, schema } from '../db';
import { ensureSchema } from '../db/ensure-schema';
import { createRateLimitMiddleware, type AppEnv } from '../middleware/auth-guard';
import { DurableSeatLockManager, type SeatRoomNamespace } from '../services/durable-seat-locks';
import { SimulatedPaymentGateway } from '../services/payment-gateway';
import { PostgresSeatLockManager } from '../services/postgres-seat-locks';
import { workerPdfGenerator } from '../services/pdf-worker';
import { RealtimeHub } from '../services/realtime-sse';
import { MAX_SEATS_PER_HOLDER } from '../services/seat-locks-types';
import { MemorySeatLockManager } from '../services/seat-locks';
import { WorkerEmailQueue } from '../services/worker-email-queue';

describe('Cloudflare Worker adapters (PostgresSeatLockManager & pdf-lib)', () => {
  test('PostgresSeatLockManager gestiona locks atómicos, conflictos, TTL y rate limit en PostgreSQL', async () => {
    const pglite = new PGlite();
    const db = createPgliteDb(pglite);
    await ensureSchema(db);

    const locks = new PostgresSeatLockManager(db);
    expect(await locks.ping()).toBe(true);

    const acq1 = await locks.acquire(7, [1, 2], 'user-a', 120);
    expect(acq1.ok).toBe(true);

    // Mismo holder renueva sin conflicto
    const renew = await locks.acquire(7, [2, 3], 'user-a', 120);
    expect(renew.ok).toBe(true);

    // Otro holder choca en asiento 2
    const acq2 = await locks.acquire(7, [2, 4], 'user-b', 120);
    expect(acq2.ok).toBe(false);
    if (!acq2.ok) {
      expect(acq2.conflictSeats).toEqual([2]);
    }

    const ownOk = await locks.verifyOwnership(7, [1, 2, 3], 'user-a');
    expect(ownOk.ok).toBe(true);

    const ownBad = await locks.verifyOwnership(7, [2], 'user-b');
    expect(ownBad.ok).toBe(false);

    const active = await locks.getLocksForHorario(7);
    expect(active.size).toBe(3);
    expect(active.get(2)?.holderId).toBe('user-a');
    expect((active.get(2)?.ttlSeconds ?? 0) > 0).toBe(true);

    await locks.release(7, [1], 'user-a');
    expect((await locks.getLocksForHorario(7)).has(1)).toBe(false);

    await locks.forceRelease(7, [2, 3]);
    expect((await locks.getLocksForHorario(7)).size).toBe(0);

    // Tope atómico anti-acaparamiento de 4 asientos por pasajero en Postgres
    expect(await locks.acquire(8, [1, 2], 'user-a', 120)).toEqual({ ok: true });
    expect(await locks.acquire(8, [3, 4], 'user-a', 120)).toEqual({ ok: true });
    expect(await locks.acquire(8, [5], 'user-a', 120)).toEqual({
      ok: false,
      conflictSeats: [],
      limitExceeded: true,
      maxSeats: 4,
    });
    expect(await locks.acquire(8, [5, 6, 7, 8], 'user-b', 120)).toEqual({ ok: true });

    // Rate limit
    expect(await locks.checkRateLimit('auth:1.2.3.4', 2, 60)).toBe(true);
    expect(await locks.checkRateLimit('auth:1.2.3.4', 2, 60)).toBe(true);
    expect(await locks.checkRateLimit('auth:1.2.3.4', 2, 60)).toBe(false);
  });

  test('workerPdfGenerator genera PDFs válidos en JS puro con tildes y QR vectorial', async () => {
    const keys = generateSigningKeyPair();
    const qrToken = signTicketPayload(
      {
        v: 1,
        jti: '11111111-1111-4111-8111-111111111111',
        bid: 42,
        hid: 7,
        ruc: '9900000000001',
        ori: 'Quito',
        dst: 'Guayaquil',
        fec: '2026-12-01',
        hor: '08:30',
        s: [4, 5],
        ced: '1710000001',
        nom: 'José Peña Calderón',
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      keys.privateKeyHex
    );

    const ticketPdf = await workerPdfGenerator.generateTicketPdf({
      idBoleto: 42,
      jti: '11111111-1111-4111-8111-111111111111',
      cooperativaNombre: 'Cooperativa Norte Express',
      cooperativaRuc: '9900000000001',
      pasajeroNombre: 'José Peña Calderón',
      pasajeroCedula: '1710000001',
      pasajeroCorreo: 'jose@gobussec.com',
      origen: 'Quito (Quitumbe)',
      destino: 'Guayaquil — Terminal',
      fechaViaje: '2026-12-01',
      horaSalida: '08:30',
      unidadPlaca: 'PAA-1234',
      asientos: [4, 5],
      monto: 24.5,
      estado: 'EMITIDO',
      fechaCompra: '2026-11-28T12:00:00Z',
      qrToken,
    });

    const header = Buffer.from(ticketPdf.subarray(0, 5)).toString('ascii');
    expect(header).toBe('%PDF-');
    expect(ticketPdf.length).toBeGreaterThan(1500);

    const reportPdf = await workerPdfGenerator.generateSalesReportPdf(
      'Cooperativa Norte Express',
      '9900000000001',
      [
        { ruta: 'Quito → Guayaquil', boletos: 15, ingresos: 187.5 },
        { ruta: 'Quito — Cuenca', boletos: 8, ingresos: 120.0 },
      ]
    );
    expect(Buffer.from(reportPdf.subarray(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(reportPdf.length).toBeGreaterThan(1000);
  });

  test('loadConfig exige ED25519_PRIVATE_KEY cuando requirePersistentSigningKey=true', () => {
    const baseEnv = {
      BETTER_AUTH_SECRET: 'worker-secret-test-minimum-32-characters!!',
    };

    expect(() => loadConfig(baseEnv, { requirePersistentSigningKey: true })).toThrow(
      'ED25519_PRIVATE_KEY'
    );

    const keys = generateSigningKeyPair();
    const cfg = loadConfig(
      {
        ...baseEnv,
        ED25519_PRIVATE_KEY: keys.privateKeyHex,
      },
      { requirePersistentSigningKey: true }
    );
    expect(cfg.ed25519PrivateKey).toBe(keys.privateKeyHex);
    expect(cfg.ed25519PublicKey).toBe(keys.publicKeyHex);
  });

  test('createRateLimitMiddleware prioriza cf-connecting-ip sobre x-forwarded-for', async () => {
    const locks = new MemorySeatLockManager();
    const app = new Hono<AppEnv>();
    app.use('/test', createRateLimitMiddleware({ locks }, 'login', 1, 60));
    app.get('/test', (c) => c.json({ ok: true }));

    const first = await app.request('http://localhost/test', {
      headers: {
        'cf-connecting-ip': '198.51.100.10',
        'x-forwarded-for': '203.0.113.1',
      },
    });
    expect(first.status).toBe(200);

    // Cambia x-forwarded-for intentando evadir el límite, pero mantiene cf-connecting-ip
    const spoofed = await app.request('http://localhost/test', {
      headers: {
        'cf-connecting-ip': '198.51.100.10',
        'x-forwarded-for': '203.0.113.99',
      },
    });
    expect(spoofed.status).toBe(429);

    // Otra IP real en cf-connecting-ip sí puede pasar
    const otherUser = await app.request('http://localhost/test', {
      headers: {
        'cf-connecting-ip': '198.51.100.20',
        'x-forwarded-for': '203.0.113.99',
      },
    });
    expect(otherUser.status).toBe(200);
  });

  test('createApp incluye cabeceras de seguridad en respuestas de /api/*', async () => {
    const pglite = new PGlite();
    const db = createPgliteDb(pglite);
    await ensureSchema(db);
    const keys = generateSigningKeyPair();
    const config = loadConfig({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-only-better-auth-secret-minimum-32-chars!!',
      ED25519_PRIVATE_KEY: keys.privateKeyHex,
      ED25519_PUBLIC_KEY: keys.publicKeyHex,
    });
    const app = createApp({
      db,
      auth: createAuth(db, config),
      config,
      locks: new MemorySeatLockManager(),
      realtime: new RealtimeHub(),
      emailQueue: new WorkerEmailQueue(config, workerPdfGenerator, db, () => {}),
      payment: new SimulatedPaymentGateway(),
      pdf: workerPdfGenerator,
      lockBackend: 'memory',
    });

    const res = await app.request('http://localhost/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('strict-transport-security')).toContain('max-age=');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('access-control-allow-origin')).not.toBe('*');
  });

  test('DurableSeatLockManager coordina locks por horarioId sobre SeatRoomNamespace', async () => {
    const rooms = new Map<string, Map<number, { holderId: string; expiresAt: number }>>();
    const namespace: SeatRoomNamespace = {
      getByName(name: string) {
        if (!rooms.has(name)) rooms.set(name, new Map());
        const store = rooms.get(name)!;
        const purge = () => {
          const now = Date.now();
          for (const [seat, info] of store.entries()) {
            if (info.expiresAt <= now) store.delete(seat);
          }
        };
        return {
          async acquire(seats, holderId, ttlSeconds, maxSeatsPerHolder = MAX_SEATS_PER_HOLDER) {
            purge();
            const uniqueSeats = Array.from(new Set(seats));
            const conflicts = uniqueSeats.filter((s) => {
              const cur = store.get(s);
              return cur && cur.holderId !== holderId;
            });
            if (conflicts.length > 0) return { ok: false, conflictSeats: conflicts };
            const holderSeats = new Set<number>();
            for (const [seatNum, info] of store.entries()) {
              if (info.holderId === holderId) holderSeats.add(seatNum);
            }
            for (const s of uniqueSeats) holderSeats.add(s);
            if (holderSeats.size > maxSeatsPerHolder) {
              return { ok: false, conflictSeats: [], limitExceeded: true, maxSeats: maxSeatsPerHolder };
            }
            const expiresAt = Date.now() + ttlSeconds * 1000;
            for (const s of uniqueSeats) store.set(s, { holderId, expiresAt });
            return { ok: true };
          },
          async release(seats, holderId) {
            for (const s of seats) {
              if (store.get(s)?.holderId === holderId) store.delete(s);
            }
          },
          async forceRelease(seats) {
            for (const s of seats) store.delete(s);
          },
          async verifyOwnership(seats, holderId) {
            purge();
            for (const s of seats) {
              const cur = store.get(s);
              if (!cur) return { ok: false, reason: `La reserva del asiento ${s} expiró` };
              if (cur.holderId !== holderId) return { ok: false, reason: `Asiento ${s} ocupado` };
            }
            return { ok: true };
          },
          async getLocks() {
            purge();
            const now = Date.now();
            return Array.from(store.entries()).map(([numeroAsiento, v]) => ({
              numeroAsiento,
              holderId: v.holderId,
              ttlSeconds: Math.max(1, Math.ceil((v.expiresAt - now) / 1000)),
            }));
          },
        };
      },
    };

    const locks = new DurableSeatLockManager(namespace, new MemorySeatLockManager());
    expect(await locks.acquire(55, [3, 4], 'u1', 300)).toEqual({ ok: true });
    expect(await locks.acquire(55, [4, 5], 'u2', 300)).toEqual({ ok: false, conflictSeats: [4] });
    expect((await locks.verifyOwnership(55, [3, 4], 'u1')).ok).toBe(true);
    expect((await locks.getLocksForHorario(55)).size).toBe(2);

    await locks.release(55, [3], 'u1');
    expect((await locks.getLocksForHorario(55)).has(3)).toBe(false);
    await locks.forceRelease(55, [4]);
    expect((await locks.getLocksForHorario(55)).size).toBe(0);

    // Límite acumulado de 4 asientos por usuario en Durable Object
    expect(await locks.acquire(56, [1, 2], 'u1', 300)).toEqual({ ok: true });
    expect(await locks.acquire(56, [3, 4], 'u1', 300)).toEqual({ ok: true });
    // Renovar un asiento ya propio no duplica cuenta
    expect(await locks.acquire(56, [2], 'u1', 300)).toEqual({ ok: true });
    expect(await locks.acquire(56, [5], 'u1', 300)).toEqual({
      ok: false,
      conflictSeats: [],
      limitExceeded: true,
      maxSeats: 4,
    });
    await locks.release(56, [1], 'u1');
    expect(await locks.acquire(56, [5], 'u1', 300)).toEqual({ ok: true });
  });

  test('WorkerEmailQueue persiste correos en email_outbox y reintenta en processPendingRetries', async () => {
    const pglite = new PGlite();
    const db = createPgliteDb(pglite);
    await ensureSchema(db);
    const keys = generateSigningKeyPair();
    const config = loadConfig({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-only-better-auth-secret-minimum-32-chars!!',
      ED25519_PRIVATE_KEY: keys.privateKeyHex,
      ED25519_PUBLIC_KEY: keys.publicKeyHex,
      BREVO_API_KEY: '',
    });

    await db.insert(schema.user).values({
      id: 'u-mail-1',
      name: 'Ana Pasajera',
      email: 'ana@example.com',
      username: '1711111111',
      role: 'USUARIO',
    });
    await db.insert(schema.cooperativas).values({
      ruc: '9900000000001',
      nombre: 'Coop Test',
      direccion: 'Quito',
      estado: 'APROBADA',
    });
    const [ori] = await db.insert(schema.ciudades).values({ nombre: 'Quito' }).returning();
    const [dst] = await db.insert(schema.ciudades).values({ nombre: 'Cuenca' }).returning();
    const [rg] = await db.insert(schema.rutasGenerales).values({ origenId: ori.id, destinoId: dst.id }).returning();
    const [rf] = await db
      .insert(schema.rutasFinales)
      .values({ cooperativaRuc: '9900000000001', rutaGeneralId: rg.id, precio: 15 })
      .returning();
    const [uni] = await db
      .insert(schema.unidades)
      .values({ cooperativaRuc: '9900000000001', numero: 10, placa: 'PBA-9999', capacidad: 40 })
      .returning();
    const [hor] = await db
      .insert(schema.horarios)
      .values({ rutaFinalId: rf.id, unidadId: uni.id, fecha: '2026-12-10', horaSalida: '09:00' })
      .returning();
    const [bol] = await db
      .insert(schema.boletos)
      .values({
        jti: '22222222-2222-4222-8222-222222222222',
        usuarioId: 'u-mail-1',
        usuarioCedula: '1711111111',
        horarioId: hor.id,
        fechaViaje: '2026-12-10',
        cantidadAsientos: 1,
        asientosJson: '[1]',
        monto: 15,
        qrToken: 'GB1.test',
        paymentRef: 'PAY-1',
      })
      .returning();

    const pendingPromises: Promise<unknown>[] = [];
    const queue = new WorkerEmailQueue(config, workerPdfGenerator, db, (p) => pendingPromises.push(p));

    await queue.enqueueTicketEmail({
      cooperativaNombre: 'Coop Test',
      ticket: {
        idBoleto: bol.id,
        jti: bol.jti,
        cooperativaNombre: 'Coop Test',
        cooperativaRuc: '9900000000001',
        pasajeroNombre: 'Ana Pasajera',
        pasajeroCedula: '1711111111',
        pasajeroCorreo: 'ana@example.com',
        origen: 'Quito',
        destino: 'Cuenca',
        fechaViaje: '2026-12-10',
        horaSalida: '09:00',
        unidadPlaca: 'PBA-9999',
        asientos: [1],
        monto: 15,
        estado: 'EMITIDO',
        fechaCompra: '2026-12-03T12:00:00Z',
        qrToken: 'GB1.test',
      },
    });
    await Promise.all(pendingPromises);

    const rows = await db.select().from(schema.emailOutbox);
    expect(rows.length).toBe(1);
    expect(rows[0].status).toBe('SKIPPED');
    expect(rows[0].recipientEmail).toBe('ana@example.com');

    // Simular un correo PENDING vencido cuyo payload es inválido para probar processPendingRetries
    await db
      .update(schema.emailOutbox)
      .set({ status: 'PENDING', payloadJson: '{bad-json', nextRetryAt: new Date(Date.now() - 1000) })
      .where(eq(schema.emailOutbox.id, rows[0].id));

    const batch = await queue.processPendingRetries(5);
    expect(batch.processed).toBe(1);
    expect(batch.failed).toBe(1);
    const updated = await db.query.emailOutbox.findFirst({ where: eq(schema.emailOutbox.id, rows[0].id) });
    expect(updated?.status).toBe('FAILED');
  });

  test('auth-guard restringe ADMIN_ALLOWED_EMAILS y cooperativa_accesos_correo', async () => {
    const pglite = new PGlite();
    const db = createPgliteDb(pglite);
    await ensureSchema(db);
    const keys = generateSigningKeyPair();
    const config = loadConfig({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-only-better-auth-secret-minimum-32-chars!!',
      ED25519_PRIVATE_KEY: keys.privateKeyHex,
      ED25519_PUBLIC_KEY: keys.publicKeyHex,
      ADMIN_ALLOWED_EMAILS: 'superadmin@gobussec.com',
    });
    const auth = createAuth(db, config);
    const app = createApp({
      db,
      auth,
      config,
      locks: new MemorySeatLockManager(),
      realtime: new RealtimeHub(),
      emailQueue: new WorkerEmailQueue(config, workerPdfGenerator, db, () => {}),
      payment: new SimulatedPaymentGateway(),
      pdf: workerPdfGenerator,
      lockBackend: 'memory',
    });

    // Crear admin con correo NO incluido en ADMIN_ALLOWED_EMAILS
    await auth.api.signUpEmail({
      body: {
        email: 'otro-admin@gobussec.com',
        password: 'AdminPassword123!',
        name: 'Otro Admin',
        username: 'otroadmin',
      },
    });
    await db.update(schema.user).set({ role: 'ADMIN' }).where(eq(schema.user.username, 'otroadmin'));
    const adminLogin = await app.request('http://localhost/api/auth/sign-in/username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'otroadmin', password: 'AdminPassword123!' }),
    });
    const adminCookie = adminLogin.headers.get('set-cookie')!.split(';')[0];
    const adminBlocked = await app.request('http://localhost/api/admin/dashboard', {
      headers: { Cookie: adminCookie },
    });
    expect(adminBlocked.status).toBe(403);

    // Crear cooperativa y correo autorizado distinto al de la cuenta cooperativa
    await db.insert(schema.cooperativas).values({
      ruc: '1790000000001',
      nombre: 'Coop Andina',
      direccion: 'Quito',
      estado: 'APROBADA',
      activo: true,
    });
    await auth.api.signUpEmail({
      body: {
        email: 'coop@andina.ec',
        password: 'CoopPassword123!',
        name: 'Coop Andina',
        username: '1790000000001',
      },
    });
    await db
      .update(schema.user)
      .set({ role: 'COOPERATIVA', cooperativaRuc: '1790000000001' })
      .where(eq(schema.user.username, '1790000000001'));

    const coopLogin = await app.request('http://localhost/api/auth/sign-in/username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '1790000000001', password: 'CoopPassword123!' }),
    });
    const coopCookie = coopLogin.headers.get('set-cookie')!.split(';')[0];

    // Sin lista blanca configurada aún: puede acceder
    const coopOk = await app.request('http://localhost/api/admin/dashboard', {
      headers: { Cookie: coopCookie },
    });
    expect(coopOk.status).toBe(200);

    // Al agregar solo otro correo autorizado, la sesión actual queda bloqueada
    await db.insert(schema.cooperativaAccesosCorreo).values({
      cooperativaRuc: '1790000000001',
      email: 'gerencia@andina.ec',
      activo: true,
    });
    const coopBlocked = await app.request('http://localhost/api/admin/dashboard', {
      headers: { Cookie: coopCookie },
    });
    expect(coopBlocked.status).toBe(403);
  });
});
