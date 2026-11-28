export interface SeatLockInfo {
  numeroAsiento: number;
  holderId: string;
  ttlSeconds: number;
}

export interface SeatLockManager {
  acquire(
    horarioId: number,
    seats: number[],
    holderId: string,
    ttlSeconds?: number
  ): Promise<{ ok: true } | { ok: false; conflictSeats: number[] }>;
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
