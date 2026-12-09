/**
 * Cifrado de campos personales en reposo (AES-256-GCM con WebCrypto; funciona en Bun y Workers).
 * Formato almacenado: `enc:v1:<iv base64url>:<texto cifrado base64url>`.
 * Sin DATA_ENCRYPTION_KEY el valor se guarda en claro; los valores en claro ya existentes
 * se siguen leyendo sin cambios, de modo que se puede activar el cifrado sin migrar la base.
 */
const PREFIX = 'enc:v1:';

function toB64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(input: string): Uint8Array {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(norm.padEnd(Math.ceil(norm.length / 4) * 4, '='));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export interface FieldCrypto {
  readonly enabled: boolean;
  encrypt(value: string | null | undefined): Promise<string | null>;
  decrypt(value: string | null | undefined): Promise<string | null>;
}

export function parseEncryptionKey(keyHex: string | undefined): Uint8Array | null {
  if (!keyHex) return null;
  if (!/^[0-9a-fA-F]{64}$/.test(keyHex.trim())) {
    throw new Error('DATA_ENCRYPTION_KEY debe ser una cadena hexadecimal de 64 caracteres (32 bytes)');
  }
  return hexToBytes(keyHex.trim());
}

const cache = new Map<string, FieldCrypto>();

export function createFieldCrypto(keyHex: string | undefined): FieldCrypto {
  const cacheKey = keyHex ?? '';
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const raw = parseEncryptionKey(keyHex);
  let keyPromise: Promise<CryptoKey> | null = null;
  const getKey = () =>
    (keyPromise ??= crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']));

  const instance: FieldCrypto = {
    enabled: raw !== null,
    async encrypt(value) {
      if (value === null || value === undefined) return null;
      if (!raw || value.startsWith(PREFIX)) return value;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        await getKey(),
        new TextEncoder().encode(value)
      );
      return `${PREFIX}${toB64Url(iv)}:${toB64Url(new Uint8Array(ct))}`;
    },
    async decrypt(value) {
      if (value === null || value === undefined) return null;
      if (!value.startsWith(PREFIX)) return value; // dato en claro previo al cifrado
      if (!raw) throw new Error('Dato cifrado y DATA_ENCRYPTION_KEY no configurada');
      const [ivB64, ctB64] = value.slice(PREFIX.length).split(':');
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64Url(ivB64) as BufferSource },
        await getKey(),
        fromB64Url(ctB64) as BufferSource
      );
      return new TextDecoder().decode(plain);
    },
  };
  cache.set(cacheKey, instance);
  return instance;
}
