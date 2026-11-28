import { Queue, Worker } from 'bullmq';
import type Redis from 'ioredis';
import type { AppConfig } from '../config/env';
import { generateTicketPdf } from './pdf-typst';
import { sendTicketWithBrevo } from './brevo-mailer';
import type { EmailJobData, EmailQueueService } from './email-queue-types';

export type { EmailJobData, EmailQueueService };

export class BullMqEmailQueue implements EmailQueueService {
  private queue: Queue<EmailJobData>;
  private worker: Worker<EmailJobData>;

  constructor(connection: Redis, config: AppConfig) {
    this.queue = new Queue<EmailJobData>('gobuss-ticket-emails', {
      connection: connection as unknown as never,
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });

    this.worker = new Worker<EmailJobData>(
      'gobuss-ticket-emails',
      async (job) => {
        const { ticket } = job.data;
        const pdfBytes = await generateTicketPdf(ticket);
        await sendTicketWithBrevo(
          {
            idBoleto: ticket.idBoleto,
            toEmail: ticket.pasajeroCorreo,
            toName: ticket.pasajeroNombre,
            ruta: `${ticket.origen} - ${ticket.destino}`,
            fechaViaje: ticket.fechaViaje,
            horaSalida: ticket.horaSalida,
            asientos: ticket.asientos,
            monto: ticket.monto,
            pdfBase64: Buffer.from(pdfBytes).toString('base64'),
          },
          config
        );
      },
      { connection: connection as unknown as never }
    );
  }

  async enqueueTicketEmail(data: EmailJobData): Promise<void> {
    await this.queue.add(`ticket-${data.ticket.idBoleto}`, data);
  }

  async close(): Promise<void> {
    await this.worker.close();
    await this.queue.close();
  }
}

export class MemoryEmailQueue implements EmailQueueService {
  constructor(private readonly config: AppConfig) {}

  async enqueueTicketEmail(data: EmailJobData): Promise<void> {
    // No bloquear el request HTTP; en entorno sin Redis se intenta en background con reintento simple
    queueMicrotask(async () => {
      if (!this.config.brevoApiKey) return;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const pdfBytes = await generateTicketPdf(data.ticket);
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
              pdfBase64: Buffer.from(pdfBytes).toString('base64'),
            },
            this.config
          );
          return;
        } catch (err) {
          if (attempt === 3) {
            console.error('[EmailQueue] Falló envío Brevo tras reintentos:', err);
          } else {
            await new Promise((r) => setTimeout(r, 500 * attempt));
          }
        }
      }
    });
  }

  async close(): Promise<void> {}
}
