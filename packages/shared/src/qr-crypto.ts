import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';

// Habilita firma y verificación Ed25519 síncrona sin depender de crypto.subtle (seguro en HTTP LAN y Node/Bun)
ed.etc.sha512Sync = (...m) => sha512(ed.etc.concatBytes(...m));

export interface TicketQrPayload {
  v: 1;
  jti: string; // UUID único anti-replay
  bid: number; // ID del boleto
  hid: number; // ID del horario
  ruc: string; // RUC de la cooperativa
  ori: string; // Ciudad origen
  dst: string; // Ciudad destino
  fec: string; // YYYY-MM-DD
  hor: string; // HH:mm
  s: number[]; // Números de asiento
  ced: string; // Cédula del pasajero
  nom: string; // Nombre del pasajero
  exp: number; // Timestamp unix en segundos (validez de viaje)
}

export type VerifyTicketResult =
  | { valid: true; payload: TicketQrPayload }
  | { valid: false; reason: 'FORMATO_INVALIDO' | 'FIRMA_INVALIDA' | 'EXPIRADO' | 'PAYLOAD_CORRUPTO' };

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Hex inválido');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function generateSigningKeyPair(): { privateKeyHex: string; publicKeyHex: string } {
  const priv = ed.utils.randomPrivateKey();
  const pub = ed.getPublicKey(priv);
  return {
    privateKeyHex: bytesToHex(priv),
    publicKeyHex: bytesToHex(pub),
  };
}

export function derivePublicKeyHex(privateKeyHex: string): string {
  return bytesToHex(ed.getPublicKey(hexToBytes(privateKeyHex)));
}

export function signTicketPayload(payload: TicketQrPayload, privateKeyHex: string): string {
  const encoder = new TextEncoder();
  const payloadBytes = encoder.encode(JSON.stringify(payload));
  const payloadB64 = toBase64Url(payloadBytes);
  const messageBytes = encoder.encode(`GB1.${payloadB64}`);
  const sig = ed.sign(messageBytes, hexToBytes(privateKeyHex));
  return `GB1.${payloadB64}.${toBase64Url(sig)}`;
}

export function verifyTicketToken(
  token: string,
  publicKeyHex: string,
  nowUnixSec: number = Math.floor(Date.now() / 1000)
): VerifyTicketResult {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'GB1') {
    return { valid: false, reason: 'FORMATO_INVALIDO' };
  }

  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) {
    return { valid: false, reason: 'FORMATO_INVALIDO' };
  }

  try {
    const encoder = new TextEncoder();
    const messageBytes = encoder.encode(`GB1.${payloadB64}`);
    const sigBytes = fromBase64Url(sigB64);
    const pubBytes = hexToBytes(publicKeyHex);

    const isValidSig = ed.verify(sigBytes, messageBytes, pubBytes);
    if (!isValidSig) {
      return { valid: false, reason: 'FIRMA_INVALIDA' };
    }

    const jsonText = new TextDecoder().decode(fromBase64Url(payloadB64));
    const payload = JSON.parse(jsonText) as TicketQrPayload;

    if (
      payload.v !== 1 ||
      typeof payload.jti !== 'string' ||
      typeof payload.bid !== 'number' ||
      typeof payload.hid !== 'number' ||
      !Array.isArray(payload.s)
    ) {
      return { valid: false, reason: 'PAYLOAD_CORRUPTO' };
    }

    if (typeof payload.exp === 'number' && nowUnixSec > payload.exp) {
      return { valid: false, reason: 'EXPIRADO' };
    }

    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'FIRMA_INVALIDA' };
  }
}
