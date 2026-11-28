import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { extractRows, schema, type AppDatabase } from '../db/pg';
import type { SeatLockInfo, SeatLockManager } from './seat-locks-types';

const DEFAULT_TTL_SEC = 900; // 15 minutos

export class PostgresSeatLockManager implements SeatLockManager {
  constructor(private readonly db: AppDatabase) {}

  async acquire(
    horarioId: number,
    seats: number[],
    holderId: string,
    ttlSeconds: number = DEFAULT_TTL_SEC
  ): Promise<{ ok: true } | { ok: false; conflictSeats: number[] }> {
    if (seats.length === 0) return { ok: true };

    return this.db.transaction(async (tx) => {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

      await tx
        .delete(schema.seatLocks)
        .where(and(eq(schema.seatLocks.horarioId, horarioId), lte(schema.seatLocks.expiresAt, now)));

      const existing = await tx
        .select()
        .from(schema.seatLocks)
        .where(
          and(
            eq(schema.seatLocks.horarioId, horarioId),
            inArray(schema.seatLocks.numeroAsiento, seats)
          )
        );

      const conflictSeats = existing
        .filter((row) => row.holderId !== holderId)
        .map((row) => row.numeroAsiento);

      if (conflictSeats.length > 0) {
        return { ok: false as const, conflictSeats };
      }

      await tx
        .insert(schema.seatLocks)
        .values(
          seats.map((numeroAsiento) => ({
            horarioId,
            numeroAsiento,
            holderId,
            expiresAt,
          }))
        )
        .onConflictDoUpdate({
          target: [schema.seatLocks.horarioId, schema.seatLocks.numeroAsiento],
          set: { holderId, expiresAt },
        });

      return { ok: true as const };
    });
  }

  async release(horarioId: number, seats: number[], holderId: string): Promise<void> {
    if (seats.length === 0) return;
    await this.db
      .delete(schema.seatLocks)
      .where(
        and(
          eq(schema.seatLocks.horarioId, horarioId),
          eq(schema.seatLocks.holderId, holderId),
          inArray(schema.seatLocks.numeroAsiento, seats)
        )
      );
  }

  async forceRelease(horarioId: number, seats: number[]): Promise<void> {
    if (seats.length === 0) return;
    await this.db
      .delete(schema.seatLocks)
      .where(
        and(
          eq(schema.seatLocks.horarioId, horarioId),
          inArray(schema.seatLocks.numeroAsiento, seats)
        )
      );
  }

  async verifyOwnership(
    horarioId: number,
    seats: number[],
    holderId: string
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (seats.length === 0) return { ok: true };
    const now = new Date();
    const rows = await this.db
      .select()
      .from(schema.seatLocks)
      .where(
        and(
          eq(schema.seatLocks.horarioId, horarioId),
          inArray(schema.seatLocks.numeroAsiento, seats),
          gt(schema.seatLocks.expiresAt, now)
        )
      );

    const bySeat = new Map(rows.map((r) => [r.numeroAsiento, r.holderId]));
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

  async getLocksForHorario(horarioId: number): Promise<Map<number, SeatLockInfo>> {
    const now = new Date();
    const rows = await this.db
      .select()
      .from(schema.seatLocks)
      .where(and(eq(schema.seatLocks.horarioId, horarioId), gt(schema.seatLocks.expiresAt, now)));

    const result = new Map<number, SeatLockInfo>();
    for (const row of rows) {
      const ttlSeconds = Math.max(1, Math.ceil((row.expiresAt.getTime() - now.getTime()) / 1000));
      result.set(row.numeroAsiento, {
        numeroAsiento: row.numeroAsiento,
        holderId: row.holderId,
        ttlSeconds,
      });
    }
    return result;
  }

  async checkRateLimit(key: string, maxAttempts: number, windowSeconds: number): Promise<boolean> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + windowSeconds * 1000);
    const nowIso = now.toISOString();
    const expiresIso = expiresAt.toISOString();

    const res = await this.db.execute(sql`
      INSERT INTO "rate_limits" ("key", "count", "expires_at")
      VALUES (${key}, 1, ${expiresIso}::timestamptz)
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "rate_limits"."expires_at" <= ${nowIso}::timestamptz THEN 1
          ELSE "rate_limits"."count" + 1
        END,
        "expires_at" = CASE
          WHEN "rate_limits"."expires_at" <= ${nowIso}::timestamptz THEN ${expiresIso}::timestamptz
          ELSE "rate_limits"."expires_at"
        END
      RETURNING "count"
    `);

    const rows = extractRows<{ count: number }>(res);
    const count = Number(rows[0]?.count ?? 1);
    return count <= maxAttempts;
  }

  async ping(): Promise<boolean> {
    try {
      await this.db.execute(sql`SELECT 1`);
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {}
}
