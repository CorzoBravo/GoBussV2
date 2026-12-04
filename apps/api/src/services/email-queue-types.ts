import type { TicketPdfInput } from './pdf-types';

export interface EmailJobData {
  ticket: TicketPdfInput;
  cooperativaNombre: string;
}

export interface EmailQueueService {
  enqueueTicketEmail(data: EmailJobData): Promise<void>;
  retryById?(outboxId: number): Promise<{ ok: boolean; status: string; error?: string } | null>;
  close(): Promise<void>;
}
