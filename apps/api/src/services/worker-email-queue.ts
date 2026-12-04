import { and, asc, eq, isNull, lte, or } from 'drizzle-orm';
import type { AppConfig } from '../config/env';
import { schema, type AppDatabase } from '../db/pg';
import { sendTicketWithBrevo } from './brevo-mailer';
import type { EmailJobData, EmailQueueService } from './email-queue-types';
import type { PdfGenerator } from './pdf-types';

const DEFAULT_MAX_ATTEMPTS = 5;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export class WorkerEmailQueue implements EmailQueueService {
  constructor(
    private readonly config: AppConfig,
    private readonly pdf: PdfGenerator,
    private readonly db: AppDatabase,
    private readonly waitUntil: (promise: Promise<unknown>) => void
  ) {}

  async enqueueTicketEmail(data: EmailJobData): Promise<void> {
    const subject = `Tu Boleto GoBuss #${data.ticket.idBoleto} (${data.ticket.origen} - ${data.ticket.destino})`;
    const initialStatus = this.config.brevoApiKey?.trim() ? 'PENDING' : 'SKIPPED';
    const initialError = initialStatus === 'SKIPPED' ? 'BREVO_API_KEY no configurada' : null;

    const [row] = await this.db
      .insert(schema.emailOutbox)
      .values({
        boletoId: data.ticket.idBoleto,
        cooperativaRuc: data.ticket.cooperativaRuc,
        recipientEmail: data.ticket.pasajeroCorreo,
        recipientName: data.ticket.pasajeroNombre,
        subject,
        payloadJson: JSON.stringify(data),
        status: initialStatus,
        attempts: 0,
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
        lastError: initialError,
        nextRetryAt: initialStatus === 'PENDING' ? new Date() : null,
      })
      .returning();

    if (!row || initialStatus !== 'PENDING') return;

    this.waitUntil(this.deliverOutboxRow(row.id, data, 0, row.maxAttempts));
  }

  async deliverOutboxRow(
    outboxId: number,
    data: EmailJobData,
    currentAttempts: number,
    maxAttempts: number = DEFAULT_MAX_ATTEMPTS
  ): Promise<{ ok: boolean; status: string; error?: string }> {
    if (!this.config.brevoApiKey?.trim()) {
      await this.db
        .update(schema.emailOutbox)
        .set({
          status: 'SKIPPED',
          lastError: 'BREVO_API_KEY no configurada',
          updatedAt: new Date(),
        })
        .where(eq(schema.emailOutbox.id, outboxId));
      return { ok: false, status: 'SKIPPED', error: 'BREVO_API_KEY no configurada' };
    }

    const nextAttempts = currentAttempts + 1;
    try {
      const pdfBytes = await this.pdf.generateTicketPdf(data.ticket);
      const pdfBase64 = toBase64(pdfBytes);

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

      const now = new Date();
      await this.db
        .update(schema.emailOutbox)
        .set({
          status: 'SENT',
          attempts: nextAttempts,
          lastError: null,
          nextRetryAt: null,
          sentAt: now,
          updatedAt: now,
        })
        .where(eq(schema.emailOutbox.id, outboxId));

      return { ok: true, status: 'SENT' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const exhausted = nextAttempts >= maxAttempts;
      const delayMinutes = Math.pow(2, nextAttempts);
      const nextRetryAt = exhausted ? null : new Date(Date.now() + delayMinutes * 60_000);

      await this.db
        .update(schema.emailOutbox)
        .set({
          status: exhausted ? 'FAILED' : 'PENDING',
          attempts: nextAttempts,
          lastError: msg.slice(0, 500),
          nextRetryAt,
          updatedAt: new Date(),
        })
        .where(eq(schema.emailOutbox.id, outboxId));

      console.error(
        JSON.stringify({
          level: 'error',
          event: 'worker_email_send_failed',
          outboxId,
          ticketId: data.ticket.idBoleto,
          attempt: nextAttempts,
          exhausted,
          error: msg,
        })
      );

      return { ok: false, status: exhausted ? 'FAILED' : 'PENDING', error: msg };
    }
  }

  async processPendingRetries(limit: number = 10): Promise<{ processed: number; sent: number; failed: number }> {
    const now = new Date();
    const pendingRows = await this.db
      .select()
      .from(schema.emailOutbox)
      .where(
        and(
          eq(schema.emailOutbox.status, 'PENDING'),
          or(isNull(schema.emailOutbox.nextRetryAt), lte(schema.emailOutbox.nextRetryAt, now))
        )
      )
      .orderBy(asc(schema.emailOutbox.id))
      .limit(limit);

    let sent = 0;
    let failed = 0;
    for (const row of pendingRows) {
      try {
        const parsed = JSON.parse(row.payloadJson) as EmailJobData;
        const outcome = await this.deliverOutboxRow(row.id, parsed, row.attempts, row.maxAttempts);
        if (outcome.ok) sent++;
        else failed++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await this.db
          .update(schema.emailOutbox)
          .set({ status: 'FAILED', lastError: `Payload inválido: ${msg}`, updatedAt: new Date() })
          .where(eq(schema.emailOutbox.id, row.id));
        failed++;
      }
    }

    return { processed: pendingRows.length, sent, failed };
  }

  async retryById(outboxId: number): Promise<{ ok: boolean; status: string; error?: string } | null> {
    const row = await this.db.query.emailOutbox.findFirst({
      where: eq(schema.emailOutbox.id, outboxId),
    });
    if (!row) return null;
    const parsed = JSON.parse(row.payloadJson) as EmailJobData;
    const maxAttempts = Math.max(row.maxAttempts, row.attempts + 1);
    return this.deliverOutboxRow(row.id, parsed, row.attempts, maxAttempts);
  }

  async close(): Promise<void> {}
}
