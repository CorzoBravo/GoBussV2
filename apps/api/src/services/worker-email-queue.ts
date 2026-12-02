import type { AppConfig } from '../config/env';
import { sendTicketWithBrevo } from './brevo-mailer';
import type { EmailJobData, EmailQueueService } from './email-queue-types';
import type { PdfGenerator } from './pdf-types';

export class WorkerEmailQueue implements EmailQueueService {
  constructor(
    private readonly config: AppConfig,
    private readonly pdf: PdfGenerator,
    private readonly waitUntil: (promise: Promise<unknown>) => void
  ) {}

  async enqueueTicketEmail(data: EmailJobData): Promise<void> {
    if (!this.config.brevoApiKey) return;

    const job = (async () => {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const pdfBytes = await this.pdf.generateTicketPdf(data.ticket);
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < pdfBytes.length; i += chunk) {
            binary += String.fromCharCode(...pdfBytes.subarray(i, i + chunk));
          }
          const pdfBase64 = btoa(binary);
          await sendTicketWithBrevo(
            {
              idBoleto: data.ticket.idBoleto,
              toEmail: data.ticket.pasajeroCorreo,
              toName: data.ticket.pasajeroNombre,
              ruta: `${data.ticket.origen} - ${data.ticket.destino}`,
              fechaViaje: data.ticket.fechaViaje,
              horaSalida: data.ticket.horaSalida,
              asientos: data.ticket.asientos,
              monto: data.ticket.monto,
              pdfBase64,
            },
            this.config
          );
          return;
        } catch (err) {
          if (attempt === 2) {
            console.error(
              JSON.stringify({
                level: 'error',
                event: 'worker_email_send_failed',
                ticketId: data.ticket.idBoleto,
                attempt,
                error: err instanceof Error ? err.message : String(err),
              })
            );
          } else {
            await new Promise((r) => setTimeout(r, 400));
          }
        }
      }
    })();

    this.waitUntil(job);
  }

  async close(): Promise<void> {}
}
