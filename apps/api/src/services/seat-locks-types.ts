import { MAX_SEATS_PER_BOOKING } from '@gobuss/shared';

export const MAX_SEATS_PER_HOLDER = MAX_SEATS_PER_BOOKING;

export interface SeatLockInfo {
  numeroAsiento: number;
  holderId: string;
  ttlSeconds: number;
}

export type SeatAcquireResult =
  | { ok: true }
  | { ok: false; conflictSeats: number[]; limitExceeded?: false }
  | { ok: false; conflictSeats: []; limitExceeded: true; maxSeats: number };

export interface SeatLockManager {
  acquire(
    horarioId: number,
    seats: number[],
    holderId: string,
    ttlSeconds?: number,
    maxSeatsPerHolder?: number
  ): Promise<SeatAcquireResult>;
  release(horarioId: number, seats: number[], holderId: string): Promise<void>;
  forceRelease(horarioId: number, seats: number[]): Promise<void>;
  verifyOwnership(
    horarioId: number,
    seats: number[],
    holderId: string
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  getLocksForHorario(horarioId: number): Promise<Map<number, SeatLockInfo>>;
  checkRateLimit(key: string, maxAttempts: number, windowSeconds: number): Promise<boolean>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}
