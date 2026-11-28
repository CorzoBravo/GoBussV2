import type { TicketPdfInput } from './pdf-types';

export interface EmailJobData {
  ticket: TicketPdfInput;
  cooperativaNombre: string;
}

export interface EmailQueueService {
  enqueueTicketEmail(data: EmailJobData): Promise<void>;
  close(): Promise<void>;
}
