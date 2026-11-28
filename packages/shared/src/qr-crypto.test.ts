import { describe, expect, test } from 'bun:test';
import {
  generateSigningKeyPair,
  signTicketPayload,
  verifyTicketToken,
  type TicketQrPayload,
} from './qr-crypto';

describe('QR Ed25519 Crypto (GB1)', () => {
  test('firma y verifica un boleto válido', () => {
    const { privateKeyHex, publicKeyHex } = generateSigningKeyPair();
    const payload: TicketQrPayload = {
      v: 1,
      jti: '550e8400-e29b-41d4-a716-446655440000',
      bid: 42,
      hid: 7,
      ruc: '9900000000001',
      ori: 'Quito',
      dst: 'Cuenca',
      fec: '2026-12-03',
      hor: '08:00',
      s: [4, 5],
      ced: '9900000001',
      nom: 'Ana Pasajera',
      exp: 1900000000,
    };

    const token = signTicketPayload(payload, privateKeyHex);
    expect(token.startsWith('GB1.')).toBe(true);

    const res = verifyTicketToken(token, publicKeyHex, 1800000000);
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.payload.bid).toBe(42);
      expect(res.payload.s).toEqual([4, 5]);
    }
  });

  test('rechaza cualquier manipulación del payload (asiento cambiado)', () => {
    const { privateKeyHex, publicKeyHex } = generateSigningKeyPair();
    const payload: TicketQrPayload = {
      v: 1,
      jti: '550e8400-e29b-41d4-a716-446655440001',
      bid: 99,
      hid: 10,
      ruc: '9900000000001',
      ori: 'Quito',
      dst: 'Guayaquil',
      fec: '2026-12-03',
      hor: '10:30',
      s: [1],
      ced: '9900000001',
      nom: 'Usuario Demo',
      exp: 1900000000,
    };

    const token = signTicketPayload(payload, privateKeyHex);
    const [prefix, , sigB64] = token.split('.');
    const tamperedJson = JSON.stringify({ ...payload, s: [1, 2, 3] });
    const tamperedB64 = btoa(tamperedJson).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const tamperedToken = `${prefix}.${tamperedB64}.${sigB64}`;

    const res = verifyTicketToken(tamperedToken, publicKeyHex, 1800000000);
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.reason).toBe('FIRMA_INVALIDA');
    }
  });

  test('rechaza boleto expirado', () => {
    const { privateKeyHex, publicKeyHex } = generateSigningKeyPair();
    const token = signTicketPayload(
      {
        v: 1,
        jti: 'id-exp',
        bid: 1,
        hid: 1,
        ruc: '9900000000001',
        ori: 'A',
        dst: 'B',
        fec: '2026-01-01',
        hor: '06:00',
        s: [3],
        ced: '9900000001',
        nom: 'Test',
        exp: 1000,
      },
      privateKeyHex
    );

    const res = verifyTicketToken(token, publicKeyHex, 2000);
    expect(res).toEqual({ valid: false, reason: 'EXPIRADO' });
  });
});
