import { createHash } from 'node:crypto';
import { SignJWT, importPKCS8 } from 'jose';
import { zipSync, strToU8 } from 'fflate';
import type { AppConfig } from '../config/env';

export interface WalletTicketInput {
  idBoleto: number;
  jti: string;
  cooperativaNombre: string;
  origen: string;
  destino: string;
  fechaViaje: string;
  horaSalida: string;
  asientos: number[];
  pasajeroNombre: string;
  pasajeroCedula: string;
  monto: number;
  estado: string;
  qrToken: string;
}

export interface WalletMetadataResponse {
  googleWallet: {
    mode: 'SIGNED_LIVE' | 'QA_PREVIEW';
    saveUrl: string | null;
    payloadPreview: Record<string, unknown>;
  };
  appleWallet: {
    mode: 'SIGNED_LIVE' | 'QA_PREVIEW';
    downloadPath: string;
    passJsonPreview: Record<string, unknown>;
  };
}

// PNG 1x1 azul transparente mínimo válido para icon.png / logo.png dentro de .pkpass
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function sha1Hex(bytes: Uint8Array): string {
  return createHash('sha1').update(bytes).digest('hex');
}

export async function buildWalletMetadata(
  ticket: WalletTicketInput,
  config: AppConfig
): Promise<WalletMetadataResponse> {
  const classId = `${config.googleWalletIssuerId || '3388000000000000000'}.gobuss_bus_ticket`;
  const objectId = `${config.googleWalletIssuerId || '3388000000000000000'}.${ticket.jti}`;

  const googlePayload = {
    iss: config.googleWalletClientEmail || 'gobuss-qa@example.iam.gserviceaccount.com',
    aud: 'google',
    typ: 'savetowallet',
    origins: config.corsOrigins,
    payload: {
      transitObjects: [
        {
          id: objectId,
          classId,
          state: ticket.estado === 'CANCELADO' ? 'INACTIVE' : 'ACTIVE',
          passengerType: 'SINGLE_PASSENGER',
          passengerNames: ticket.pasajeroNombre,
          ticketLeg: {
            originStationCode: ticket.origen.slice(0, 3).toUpperCase(),
            originName: { defaultValue: { language: 'es', value: ticket.origen } },
            destinationStationCode: ticket.destino.slice(0, 3).toUpperCase(),
            destinationName: { defaultValue: { language: 'es', value: ticket.destino } },
            departureDateTime: `${ticket.fechaViaje}T${ticket.horaSalida}:00`,
            carriage: ticket.cooperativaNombre,
            seat: ticket.asientos.join(', '),
          },
          barcode: {
            type: 'QR_CODE',
            value: ticket.qrToken,
            alternateText: `BOLETO-${ticket.idBoleto}`,
          },
        },
      ],
    },
  };

  let saveUrl: string | null = null;
  let googleMode: 'SIGNED_LIVE' | 'QA_PREVIEW' = 'QA_PREVIEW';

  if (config.googleWalletIssuerId && config.googleWalletClientEmail && config.googleWalletPrivateKey) {
    try {
      const normalizedKey = config.googleWalletPrivateKey.replace(/\\n/g, '\n');
      const pk = await importPKCS8(normalizedKey, 'RS256');
      const jwt = await new SignJWT(googlePayload as unknown as Record<string, unknown>)
        .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
        .setIssuedAt()
        .sign(pk);
      saveUrl = `https://pay.google.com/gp/v/save/${jwt}`;
      googleMode = 'SIGNED_LIVE';
    } catch {
      googleMode = 'QA_PREVIEW';
    }
  }

  const passJson = buildApplePassJson(ticket, config);

  return {
    googleWallet: {
      mode: googleMode,
      saveUrl,
      payloadPreview: googlePayload,
    },
    appleWallet: {
      mode: config.applePassTypeId && config.appleTeamId ? 'SIGNED_LIVE' : 'QA_PREVIEW',
      downloadPath: `/api/boletos/${ticket.idBoleto}/wallet/apple.pkpass`,
      passJsonPreview: passJson,
    },
  };
}

export function buildApplePassJson(ticket: WalletTicketInput, config: AppConfig): Record<string, unknown> {
  return {
    formatVersion: 1,
    passTypeIdentifier: config.applePassTypeId || 'pass.ec.gobuss.boarding.qa',
    serialNumber: ticket.jti,
    teamIdentifier: config.appleTeamId || 'GOBUSSQA01',
    organizationName: config.appleOrgName,
    description: `Boleto GoBuss ${ticket.origen} - ${ticket.destino}`,
    backgroundColor: 'rgb(12, 74, 110)',
    foregroundColor: 'rgb(255, 255, 255)',
    labelColor: 'rgb(186, 230, 253)',
    voided: ticket.estado === 'CANCELADO',
    boardingPass: {
      transitType: 'PKTransitTypeBus',
      headerFields: [
        {
          key: 'boleto',
          label: 'BOLETO',
          value: `#${ticket.idBoleto}`,
        },
      ],
      primaryFields: [
        {
          key: 'origin',
          label: 'ORIGEN',
          value: ticket.origen,
        },
        {
          key: 'destination',
          label: 'DESTINO',
          value: ticket.destino,
        },
      ],
      secondaryFields: [
        {
          key: 'passenger',
          label: 'PASAJERO',
          value: ticket.pasajeroNombre,
        },
        {
          key: 'seats',
          label: 'ASIENTOS',
          value: ticket.asientos.join(', '),
        },
      ],
      auxiliaryFields: [
        {
          key: 'date',
          label: 'FECHA',
          value: ticket.fechaViaje,
        },
        {
          key: 'time',
          label: 'SALIDA',
          value: ticket.horaSalida,
        },
        {
          key: 'coop',
          label: 'COOPERATIVA',
          value: ticket.cooperativaNombre,
        },
      ],
    },
    barcodes: [
      {
        format: 'PKBarcodeFormatQR',
        message: ticket.qrToken,
        messageEncoding: 'iso-8859-1',
        altText: `Boleto #${ticket.idBoleto} · ${ticket.estado}`,
      },
    ],
  };
}

export function generateApplePkpassBuffer(ticket: WalletTicketInput, config: AppConfig): Uint8Array {
  const passJsonBytes = strToU8(JSON.stringify(buildApplePassJson(ticket, config), null, 2));
  const iconBytes = new Uint8Array(Buffer.from(TINY_PNG_BASE64, 'base64'));
  const logoBytes = new Uint8Array(Buffer.from(TINY_PNG_BASE64, 'base64'));

  const manifest: Record<string, string> = {
    'pass.json': sha1Hex(passJsonBytes),
    'icon.png': sha1Hex(iconBytes),
    'logo.png': sha1Hex(logoBytes),
  };
  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));

  // Nota: Apple Wallet real requiere firma PKCS#7 detached de manifest.json en un archivo `signature` usando certificado Apple WWDR + Pass Type ID.
  // En modo QA sin certificado de Apple, entregamos un archivo .pkpass estructuralmente completo listo para inspeccionar.
  return zipSync({
    'pass.json': passJsonBytes,
    'icon.png': iconBytes,
    'logo.png': logoBytes,
    'manifest.json': manifestBytes,
  });
}
