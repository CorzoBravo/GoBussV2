import Dexie, { type Table } from 'dexie';
import { verifyTicketToken } from '@gobuss/shared';

export interface OfflineManifest {
  horarioId: number;
  publicKeyHex: string;
  generadoAt: string;
  boletos: Array<{
    idBoleto: number;
    jti: string;
    pasajeroCedula: string;
    pasajeroNombre: string;
    asientos: number[];
    estado: string;
    abordadoAt: string | null;
  }>;
}

export interface OfflinePendingScan {
  id?: number;
  horarioId: number;
  jti: string;
  qrToken: string;
  scannedAt: string;
  pasajero: string;
  asientos: number[];
}

class GoBussOfflineDB extends Dexie {
  manifests!: Table<OfflineManifest, number>;
  pendingScans!: Table<OfflinePendingScan, number>;
  usedJtis!: Table<{ jti: string; horarioId: number; scannedAt: string }, string>;

  constructor() {
    super('gobuss_v2_offline');
    this.version(1).stores({
      manifests: 'horarioId',
      pendingScans: '++id, horarioId, jti',
      usedJtis: 'jti, horarioId',
    });
  }
}

export const offlineDb = new GoBussOfflineDB();

export async function saveManifestOffline(manifest: OfflineManifest): Promise<void> {
  await offlineDb.manifests.put(manifest);
  for (const b of manifest.boletos) {
    if (b.estado === 'ABORDADO') {
      await offlineDb.usedJtis.put({
        jti: b.jti,
        horarioId: manifest.horarioId,
        scannedAt: b.abordadoAt || new Date().toISOString(),
      });
    }
  }
}

export interface OfflineVerifyResult {
  ok: boolean;
  resultado: string;
  message: string;
  pasajero?: string;
  cedula?: string;
  asientos?: number[];
  offlineMode: true;
}

export async function verifyTicketOffline(
  qrToken: string,
  horarioId: number
): Promise<OfflineVerifyResult> {
  const manifest = await offlineDb.manifests.get(horarioId);
  if (!manifest) {
    return {
      ok: false,
      resultado: 'SIN_MANIFIESTO_OFFLINE',
      message: 'Sin conexión y sin manifiesto descargado para este horario. Descárgalo antes de salir.',
      offlineMode: true,
    };
  }

  const cryptoRes = verifyTicketToken(qrToken, manifest.publicKeyHex);
  if (!cryptoRes.valid) {
    return {
      ok: false,
      resultado: cryptoRes.reason,
      message:
        cryptoRes.reason === 'EXPIRADO'
          ? 'Boleto expirado'
          : 'Código QR inválido o adulterado (firma Ed25519 rechazada)',
      offlineMode: true,
    };
  }

  const p = cryptoRes.payload;
  if (p.hid !== horarioId) {
    return {
      ok: false,
      resultado: 'HORARIO_INCORRECTO',
      message: `El boleto pertenece al horario #${p.hid}, no al #${horarioId}`,
      offlineMode: true,
    };
  }

  const ticketInManifest = manifest.boletos.find((b) => b.jti === p.jti);
  if (ticketInManifest && ticketInManifest.estado === 'CANCELADO') {
    return {
      ok: false,
      resultado: 'BOLETO_CANCELADO',
      message: 'BOLETO CANCELADO: Este pasaje fue anulado antes de la salida.',
      pasajero: p.nom,
      offlineMode: true,
    };
  }

  const alreadyUsed = await offlineDb.usedJtis.get(p.jti);
  if (alreadyUsed) {
    return {
      ok: false,
      resultado: 'YA_ABORDADO',
      message: `Boleto YA ESCANEADO offline el ${new Date(alreadyUsed.scannedAt).toLocaleTimeString()}`,
      pasajero: p.nom,
      asientos: p.s,
      offlineMode: true,
    };
  }

  const scannedAt = new Date().toISOString();
  await offlineDb.usedJtis.put({ jti: p.jti, horarioId, scannedAt });
  await offlineDb.pendingScans.add({
    horarioId,
    jti: p.jti,
    qrToken,
    scannedAt,
    pasajero: p.nom,
    asientos: p.s,
  });

  return {
    ok: true,
    resultado: 'VALIDO',
    message: `Abordaje válido (OFFLINE): ${p.nom}`,
    pasajero: p.nom,
    cedula: p.ced,
    asientos: p.s,
    offlineMode: true,
  };
}
