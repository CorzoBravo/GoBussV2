import { MAX_SEATS_PER_HOLDER, type SeatAcquireResult, type SeatLockInfo, type SeatLockManager } from './seat-locks-types';

const DEFAULT_TTL_SEC = 900;

export interface SeatRoomStub {
  acquire(
    seats: number[],
    holderId: string,
    ttlSeconds: number,
    maxSeatsPerHolder?: number
  ): Promise<SeatAcquireResult>;
  release(seats: number[], holderId: string): Promise<void>;
  forceRelease(seats: number[]): Promise<void>;
  verifyOwnership(
    seats: number[],
    holderId: string
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  getLocks(): Promise<SeatLockInfo[]>;
}

export interface SeatRoomNamespace {
  getByName(name: string): SeatRoomStub;
}

export class DurableSeatLockManager implements SeatLockManager {
  constructor(
    private readonly namespace: SeatRoomNamespace,
    private readonly fallback: Pick<SeatLockManager, 'checkRateLimit' | 'ping' | 'close'>
  ) {}

  private room(horarioId: number): SeatRoomStub {
    return this.namespace.getByName(`horario-${horarioId}`);
  }

  acquire(
    horarioId: number,
    seats: number[],
    holderId: string,
    ttlSeconds: number = DEFAULT_TTL_SEC,
    maxSeatsPerHolder: number = MAX_SEATS_PER_HOLDER
  ): Promise<SeatAcquireResult> {
    return this.room(horarioId).acquire(seats, holderId, ttlSeconds, maxSeatsPerHolder);
  }

  release(horarioId: number, seats: number[], holderId: string): Promise<void> {
    return this.room(horarioId).release(seats, holderId);
  }

  forceRelease(horarioId: number, seats: number[]): Promise<void> {
    return this.room(horarioId).forceRelease(seats);
  }

  verifyOwnership(
    horarioId: number,
    seats: number[],
    holderId: string
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    return this.room(horarioId).verifyOwnership(seats, holderId);
  }

  async getLocksForHorario(horarioId: number): Promise<Map<number, SeatLockInfo>> {
    const list = await this.room(horarioId).getLocks();
    return new Map(list.map((item) => [item.numeroAsiento, item]));
  }

  checkRateLimit(key: string, maxAttempts: number, windowSeconds: number): Promise<boolean> {
    return this.fallback.checkRateLimit(key, maxAttempts, windowSeconds);
  }

  ping(): Promise<boolean> {
    return this.fallback.ping();
  }

  close(): Promise<void> {
    return this.fallback.close();
  }
}
