import { describe, expect, test } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { generateSigningKeyPair, signTicketPayload } from '@gobuss/shared';
import { createPgliteDb } from '../db';
import { ensureSchema } from '../db/ensure-schema';
import { PostgresSeatLockManager } from '../services/postgres-seat-locks';
import { workerPdfGenerator } from '../services/pdf-worker';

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
});
