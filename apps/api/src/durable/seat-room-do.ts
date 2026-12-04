import { DurableObject } from 'cloudflare:workers';
import { MAX_SEATS_PER_HOLDER, type SeatAcquireResult, type SeatLockInfo } from '../services/seat-locks-types';

interface SeatLockRow extends Record<string, SqlStorageValue> {
  seat_number: number;
  holder_id: string;
  expires_at: number;
}

export class SeatRoomDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS seat_locks (
          seat_number INTEGER PRIMARY KEY,
          holder_id TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        )
      `);
    });
  }

  private purgeExpired(nowMs: number): void {
    this.ctx.storage.sql.exec('DELETE FROM seat_locks WHERE expires_at <= ?', nowMs);
  }

  private async syncAlarm(): Promise<void> {
    const row = this.ctx.storage.sql
      .exec<{ next_exp: number | null }>('SELECT MIN(expires_at) AS next_exp FROM seat_locks')
      .toArray()[0];
    if (row && row.next_exp !== null) {
      await this.ctx.storage.setAlarm(Number(row.next_exp));
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  async acquire(
    seats: number[],
    holderId: string,
    ttlSeconds: number,
    maxSeatsPerHolder: number = MAX_SEATS_PER_HOLDER
  ): Promise<SeatAcquireResult> {
    const uniqueSeats = Array.from(new Set(seats));
    if (uniqueSeats.length === 0) return { ok: true };

    const nowMs = Date.now();
    const expiresAt = nowMs + ttlSeconds * 1000;

    const outcome: SeatAcquireResult = this.ctx.storage.transactionSync(() => {
      this.purgeExpired(nowMs);
      const existing = this.ctx.storage.sql
        .exec<SeatLockRow>('SELECT seat_number, holder_id, expires_at FROM seat_locks')
        .toArray();
      const seatSet = new Set(uniqueSeats);
      const conflictSeats = existing
        .filter((r) => seatSet.has(Number(r.seat_number)) && String(r.holder_id) !== holderId)
        .map((r) => Number(r.seat_number));

      if (conflictSeats.length > 0) {
        return { ok: false as const, conflictSeats };
      }

      const holderSeats = new Set<number>(
        existing.filter((r) => String(r.holder_id) === holderId).map((r) => Number(r.seat_number))
      );
      for (const seat of uniqueSeats) holderSeats.add(seat);
      if (holderSeats.size > maxSeatsPerHolder) {
        return {
          ok: false as const,
          conflictSeats: [] as [],
          limitExceeded: true as const,
          maxSeats: maxSeatsPerHolder,
        };
      }

      for (const seat of uniqueSeats) {
        this.ctx.storage.sql.exec(
          `INSERT INTO seat_locks (seat_number, holder_id, expires_at)
           VALUES (?, ?, ?)
           ON CONFLICT(seat_number) DO UPDATE SET
             holder_id = excluded.holder_id,
             expires_at = excluded.expires_at`,
          seat,
          holderId,
          expiresAt
        );
      }
      return { ok: true as const };
    });

    if (outcome.ok) {
      await this.syncAlarm();
    }
    return outcome;
  }

  async release(seats: number[], holderId: string): Promise<void> {
    if (seats.length === 0) return;
    this.ctx.storage.transactionSync(() => {
      this.purgeExpired(Date.now());
      for (const seat of seats) {
        this.ctx.storage.sql.exec(
          'DELETE FROM seat_locks WHERE seat_number = ? AND holder_id = ?',
          seat,
          holderId
        );
      }
    });
    await this.syncAlarm();
  }

  async forceRelease(seats: number[]): Promise<void> {
    if (seats.length === 0) return;
    this.ctx.storage.transactionSync(() => {
      for (const seat of seats) {
        this.ctx.storage.sql.exec('DELETE FROM seat_locks WHERE seat_number = ?', seat);
      }
    });
    await this.syncAlarm();
  }

  async verifyOwnership(
    seats: number[],
    holderId: string
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (seats.length === 0) return { ok: true };
    const nowMs = Date.now();
    this.purgeExpired(nowMs);
    const rows = this.ctx.storage.sql
      .exec<SeatLockRow>('SELECT seat_number, holder_id, expires_at FROM seat_locks')
      .toArray();
    const bySeat = new Map<number, string>(
      rows.map((r) => [Number(r.seat_number), String(r.holder_id)])
    );

    for (const seat of seats) {
      const owner = bySeat.get(seat);
      if (!owner) {
        return { ok: false, reason: `La reserva del asiento ${seat} expiró` };
      }
      if (owner !== holderId) {
        return { ok: false, reason: `El asiento ${seat} está reservado por otro usuario` };
      }
    }
    return { ok: true };
  }

  async getLocks(): Promise<SeatLockInfo[]> {
    const nowMs = Date.now();
    this.purgeExpired(nowMs);
    const rows = this.ctx.storage.sql
      .exec<SeatLockRow>('SELECT seat_number, holder_id, expires_at FROM seat_locks')
      .toArray();

    return rows.map((row) => ({
      numeroAsiento: Number(row.seat_number),
      holderId: String(row.holder_id),
      ttlSeconds: Math.max(1, Math.ceil((Number(row.expires_at) - nowMs) / 1000)),
    }));
  }

  async alarm(): Promise<void> {
    this.purgeExpired(Date.now());
    await this.syncAlarm();
  }
}
