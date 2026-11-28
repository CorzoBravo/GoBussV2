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
