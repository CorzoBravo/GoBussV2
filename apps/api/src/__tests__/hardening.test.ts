import { describe, expect, test } from 'bun:test';
import { createFieldCrypto } from '../services/field-crypto';
import { resolveBunClientIp, resolveCloudflareClientIp } from '../utils/client-ip';

const KEY = 'a1'.repeat(32);

describe('field-crypto (AES-256-GCM)', () => {
  test('cifra y descifra; el texto cifrado no contiene el valor y es no determinista', async () => {
    const fc = createFieldCrypto(KEY);
    const a = await fc.encrypt('0991112233');
    const b = await fc.encrypt('0991112233');
    expect(a).toStartWith('enc:v1:');
    expect(a).not.toContain('0991112233');
    expect(a).not.toBe(b);
    expect(await fc.decrypt(a)).toBe('0991112233');
  });

  test('lee datos en claro previos, tolera null y no re-cifra', async () => {
    const fc = createFieldCrypto(KEY);
    expect(await fc.decrypt('0991112233')).toBe('0991112233');
    expect(await fc.encrypt(null)).toBeNull();
    expect(await fc.decrypt(undefined)).toBeNull();
    const enc = (await fc.encrypt('x'))!;
    expect(await fc.encrypt(enc)).toBe(enc);
  });

  test('sin clave guarda en claro; con clave equivocada o dato alterado falla', async () => {
    expect(await createFieldCrypto(undefined).encrypt('abc')).toBe('abc');
    const enc = (await createFieldCrypto(KEY).encrypt('secreto'))!;
    await expect(createFieldCrypto('b2'.repeat(32)).decrypt(enc)).rejects.toThrow();
    await expect(createFieldCrypto(undefined).decrypt(enc)).rejects.toThrow();
    const tampered = enc.slice(0, -2) + (enc.endsWith('AA') ? 'BB' : 'AA');
    await expect(createFieldCrypto(KEY).decrypt(tampered)).rejects.toThrow();
  });

  test('rechaza una clave con formato inválido', () => {
    expect(() => createFieldCrypto('corta')).toThrow();
  });
});

describe('IP del cliente', () => {
  test('Docker: X-Real-IP solo se acepta si la conexión viene de un proxy privado', () => {
    const h = new Headers({ 'x-real-ip': '198.51.100.7', 'x-forwarded-for': '1.2.3.4' });
    expect(resolveBunClientIp('172.18.0.5', h)).toBe('198.51.100.7');
    expect(resolveBunClientIp('::ffff:10.0.0.2', h)).toBe('198.51.100.7');
    // Conexión directa desde Internet: las cabeceras falsas se ignoran
    expect(resolveBunClientIp('203.0.113.9', h)).toBe('203.0.113.9');
    expect(resolveBunClientIp(undefined, h)).toBe('local');
    // X-Real-IP malformado se descarta
    expect(resolveBunClientIp('172.18.0.5', new Headers({ 'x-real-ip': 'no-ip!' }))).toBe('172.18.0.5');
  });

  test('Workers: solo CF-Connecting-IP; X-Forwarded-For no cuenta', () => {
    expect(resolveCloudflareClientIp(new Headers({ 'cf-connecting-ip': '198.51.100.1' }))).toBe('198.51.100.1');
    expect(resolveCloudflareClientIp(new Headers({ 'x-forwarded-for': '1.2.3.4' }))).toBe('local');
  });
});
