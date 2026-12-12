import type { AppConfig } from '../config/env';

export interface BrevoTicketPayload {
  idBoleto: number;
  toEmail: string;
  toName: string;
  ruta: string;
  fechaViaje: string;
  horaSalida: string;
  asientos: number[];
  monto: number;
  pdfBase64: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendTicketWithBrevo(
  payload: BrevoTicketPayload,
  config: AppConfig
): Promise<{ sent: boolean; skipped?: boolean }> {
  if (!config.brevoApiKey || !config.brevoApiKey.trim()) {
    return { sent: false, skipped: true };
  }

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; color: #1c1917; max-width: 560px; margin: 0 auto;">
      <h2 style="color: #0284c7;">¡Tu boleto GoBuss está listo!</h2>
      <p>Hola <strong>${escapeHtml(payload.toName)}</strong>,</p>
      <p>Adjuntamos tu pase de abordar PDF (Boleto #${payload.idBoleto}) con código QR verificable.</p>
      <ul>
        <li><strong>Ruta:</strong> ${escapeHtml(payload.ruta)}</li>
        <li><strong>Fecha y hora:</strong> ${escapeHtml(payload.fechaViaje)} · ${escapeHtml(payload.horaSalida)}</li>
        <li><strong>Asientos:</strong> ${escapeHtml(payload.asientos.join(', '))}</li>
        <li><strong>Total (simulado):</strong> $${payload.monto.toFixed(2)}</li>
      </ul>
      <p style="font-size: 12px; color: #78716c;">Presenta el QR de tu PDF o tu Wallet al abordar el bus.</p>
    </div>
  `;

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      'api-key': config.brevoApiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: {
        email: config.brevoSenderEmail,
        name: config.brevoSenderName,
      },
      to: [{ email: payload.toEmail, name: payload.toName }],
      subject: `Tu Boleto GoBuss #${payload.idBoleto} (${payload.ruta})`,
      htmlContent,
      attachment: [
        {
          name: `boleto_${payload.idBoleto}.pdf`,
          content: payload.pdfBase64,
        },
      ],
    }),
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(`Brevo API respondió ${response.status}: ${bodyText}`);
  }

  return { sent: true };
}

export interface TransactionalEmail {
  toEmail: string;
  toName?: string;
  subject: string;
  /** Contenido ya escapado/seguro: se inserta tal cual dentro de la plantilla. */
  bodyHtml: string;
}

function renderLayout(subject: string, bodyHtml: string): string {
  return `
    <div style="font-family: Arial, sans-serif; color: #1c1917; max-width: 560px; margin: 0 auto;">
      <h2 style="color: #0284c7;">${escapeHtml(subject)}</h2>
      ${bodyHtml}
      <p style="font-size: 12px; color: #78716c; margin-top: 24px;">
        Si no solicitaste este correo, puedes ignorarlo. GoBuss nunca te pedirá tu contraseña por correo.
      </p>
    </div>
  `;
}

/** Correo transaccional simple (verificación, recuperación). Sin BREVO_API_KEY se omite el envío. */
export async function sendTransactionalEmail(
  mail: TransactionalEmail,
  config: AppConfig
): Promise<{ sent: boolean; skipped?: boolean }> {
  if (!config.brevoApiKey || !config.brevoApiKey.trim()) {
    return { sent: false, skipped: true };
  }

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: { 'api-key': config.brevoApiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { email: config.brevoSenderEmail, name: config.brevoSenderName },
      to: [{ email: mail.toEmail, name: mail.toName || mail.toEmail }],
      subject: mail.subject,
      htmlContent: renderLayout(mail.subject, mail.bodyHtml),
    }),
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(`Brevo API respondió ${response.status}: ${bodyText}`);
  }
  return { sent: true };
}

export function accountEmailBody(params: { nombre: string; texto: string; url: string; boton: string }): string {
  const url = escapeHtml(params.url);
  return `
    <p>Hola <strong>${escapeHtml(params.nombre)}</strong>,</p>
    <p>${escapeHtml(params.texto)}</p>
    <p style="margin: 24px 0;">
      <a href="${url}" style="background:#0284c7;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;">${escapeHtml(params.boton)}</a>
    </p>
    <p style="font-size:12px;color:#78716c;">Si el botón no funciona, copia este enlace en tu navegador:<br>${url}</p>
  `;
}
