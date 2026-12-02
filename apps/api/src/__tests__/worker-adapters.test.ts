import { describe, expect, test } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { Hono } from 'hono';
import { generateSigningKeyPair, signTicketPayload } from '@gobuss/shared';
import { createApp } from '../app';
import { createAuth } from '../auth';
import { loadConfig } from '../config/env';
import { createPgliteDb } from '../db';
import { ensureSchema } from '../db/ensure-schema';
import { createRateLimitMiddleware, type AppEnv } from '../middleware/auth-guard';
import { SimulatedPaymentGateway } from '../services/payment-gateway';
import { PostgresSeatLockManager } from '../services/postgres-seat-locks';
import { workerPdfGenerator } from '../services/pdf-worker';
import { RealtimeHub } from '../services/realtime-sse';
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
    app.use('/test', createRateLimitMiddleware(locks, 'login', 1, 60));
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
      emailQueue: new WorkerEmailQueue(config, workerPdfGenerator, () => {}),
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
  });
});
