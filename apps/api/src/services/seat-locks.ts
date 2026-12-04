import Redis from 'ioredis';
import {
  MAX_SEATS_PER_HOLDER,
  type SeatAcquireResult,
  type SeatLockInfo,
  type SeatLockManager,
} from './seat-locks-types';

export type { SeatAcquireResult, SeatLockInfo, SeatLockManager };

const DEFAULT_TTL_SEC = 900; // 15 minutos

const LUA_ACQUIRE = `
local ttl = tonumber(ARGV[1])
local holder = ARGV[2]
local conflicts = {}
for i = 1, #KEYS do
  local existing = redis.call('GET', KEYS[i])
  if existing and existing ~= holder then
    table.insert(conflicts, i)
  end
end
if #conflicts > 0 then
  return conflicts
end
for i = 1, #KEYS do
  redis.call('SET', KEYS[i], holder, 'EX', ttl)
end
return {}
`;

const LUA_RELEASE = `
local holder = ARGV[1]
for i = 1, #KEYS do
  local existing = redis.call('GET', KEYS[i])
  if existing == holder then
    redis.call('DEL', KEYS[i])
  end
end
return 1
`;

export class RedisSeatLockManager implements SeatLockManager {
  constructor(private readonly redis: Redis) {}

  private key(horarioId: number, seat: number): string {
    return `gobuss:lock:h:${horarioId}:s:${seat}`;
  }

  async acquire(
    horarioId: number,
    seats: number[],
    holderId: string,
    ttlSeconds: number = DEFAULT_TTL_SEC,
    maxSeatsPerHolder: number = MAX_SEATS_PER_HOLDER
  ): Promise<SeatAcquireResult> {
    const uniqueSeats = Array.from(new Set(seats));
    if (uniqueSeats.length === 0) return { ok: true };

    const currentLocks = await this.getLocksForHorario(horarioId);
    const conflictBefore = uniqueSeats.filter((s) => {
      const existing = currentLocks.get(s);
      return existing && existing.holderId !== holderId;
    });
    if (conflictBefore.length > 0) {
      return { ok: false, conflictSeats: conflictBefore };
    }

    const holderSeats = new Set<number>();
    for (const [seatNum, info] of currentLocks.entries()) {
      if (info.holderId === holderId) holderSeats.add(seatNum);
    }
    for (const s of uniqueSeats) holderSeats.add(s);
    if (holderSeats.size > maxSeatsPerHolder) {
      return {
        ok: false,
        conflictSeats: [],
        limitExceeded: true,
        maxSeats: maxSeatsPerHolder,
      };
    }

    const keys = uniqueSeats.map((s) => this.key(horarioId, s));
    const conflictIndexes = (await this.redis.eval(
      LUA_ACQUIRE,
      keys.length,
      ...keys,
      String(ttlSeconds),
      holderId
    )) as number[];

    if (conflictIndexes && conflictIndexes.length > 0) {
      return {
        ok: false,
        conflictSeats: conflictIndexes.map((idx) => uniqueSeats[idx - 1]),
      };
    }
    return { ok: true };
  }

  async release(horarioId: number, seats: number[], holderId: string): Promise<void> {
    if (seats.length === 0) return;
    const keys = seats.map((s) => this.key(horarioId, s));
    await this.redis.eval(LUA_RELEASE, keys.length, ...keys, holderId);
  }

  async forceRelease(horarioId: number, seats: number[]): Promise<void> {
    if (seats.length === 0) return;
    const keys = seats.map((s) => this.key(horarioId, s));
    await this.redis.del(...keys);
  }

  async verifyOwnership(
    horarioId: number,
    seats: number[],
    holderId: string
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    const keys = seats.map((s) => this.key(horarioId, s));
    const values = await this.redis.mget(...keys);
    for (let i = 0; i < seats.length; i++) {
      const val = values[i];
      if (!val) {
        return { ok: false, reason: `La reserva del asiento ${seats[i]} expiró o no existe` };
      }
      if (val !== holderId) {
        return { ok: false, reason: `El asiento ${seats[i]} está reservado por otro pasajero` };
      }
    }
    return { ok: true };
  }

  async getLocksForHorario(horarioId: number): Promise<Map<number, SeatLockInfo>> {
    const pattern = `gobuss:lock:h:${horarioId}:s:*`;
    const keys = await this.redis.keys(pattern);
    const map = new Map<number, SeatLockInfo>();
    if (keys.length === 0) return map;

    const pipeline = this.redis.pipeline();
    for (const k of keys) {
      pipeline.get(k);
      pipeline.ttl(k);
    }
    const results = await pipeline.exec();
    if (!results) return map;

    for (let i = 0; i < keys.length; i++) {
      const holderId = results[i * 2]?.[1] as string | null;
      const ttlSeconds = Number(results[i * 2 + 1]?.[1] ?? 0);
      const seatNum = Number(keys[i].split(':').pop());
      if (holderId && ttlSeconds > 0 && Number.isFinite(seatNum)) {
        map.set(seatNum, { numeroAsiento: seatNum, holderId, ttlSeconds });
      }
    }
    return map;
  }

  async checkRateLimit(key: string, maxAttempts: number, windowSeconds: number): Promise<boolean> {
    const fullKey = `gobuss:rl:${key}`;
    const count = await this.redis.incr(fullKey);
    if (count === 1) {
      await this.redis.expire(fullKey, windowSeconds);
    }
    return count <= maxAttempts;
  }

  async ping(): Promise<boolean> {
    const res = await this.redis.ping();
    return res === 'PONG';
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

export class MemorySeatLockManager implements SeatLockManager {
  private locks = new Map<string, { holderId: string; expiresAt: number }>();
  private rateLimits = new Map<string, { count: number; expiresAt: number }>();

  private key(horarioId: number, seat: number): string {
    return `${horarioId}:${seat}`;
  }

  private purgeExpired(now = Date.now()) {
    for (const [k, v] of this.locks.entries()) {
      if (v.expiresAt <= now) this.locks.delete(k);
    }
  }

  async acquire(
    horarioId: number,
    seats: number[],
    holderId: string,
    ttlSeconds: number = DEFAULT_TTL_SEC,
    maxSeatsPerHolder: number = MAX_SEATS_PER_HOLDER
  ): Promise<SeatAcquireResult> {
    const uniqueSeats = Array.from(new Set(seats));
    if (uniqueSeats.length === 0) return { ok: true };

    const now = Date.now();
    this.purgeExpired(now);
    const conflictSeats: number[] = [];

    for (const seat of uniqueSeats) {
      const entry = this.locks.get(this.key(horarioId, seat));
      if (entry && entry.holderId !== holderId) {
        conflictSeats.push(seat);
      }
    }
    if (conflictSeats.length > 0) {
      return { ok: false, conflictSeats };
    }

    const holderSeats = new Set<number>();
    const prefix = `${horarioId}:`;
    for (const [k, v] of this.locks.entries()) {
      if (k.startsWith(prefix) && v.holderId === holderId) {
        holderSeats.add(Number(k.slice(prefix.length)));
      }
    }
    for (const seat of uniqueSeats) holderSeats.add(seat);
    if (holderSeats.size > maxSeatsPerHolder) {
      return {
        ok: false,
        conflictSeats: [],
        limitExceeded: true,
        maxSeats: maxSeatsPerHolder,
      };
    }

    const expiresAt = now + ttlSeconds * 1000;
    for (const seat of uniqueSeats) {
      this.locks.set(this.key(horarioId, seat), { holderId, expiresAt });
    }
    return { ok: true };
  }

  async release(horarioId: number, seats: number[], holderId: string): Promise<void> {
    for (const seat of seats) {
      const k = this.key(horarioId, seat);
      const entry = this.locks.get(k);
      if (entry && entry.holderId === holderId) {
        this.locks.delete(k);
      }
    }
  }

  async forceRelease(horarioId: number, seats: number[]): Promise<void> {
    for (const seat of seats) {
      this.locks.delete(this.key(horarioId, seat));
    }
  }

  async verifyOwnership(
    horarioId: number,
    seats: number[],
    holderId: string
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    const now = Date.now();
    this.purgeExpired(now);
    for (const seat of seats) {
      const entry = this.locks.get(this.key(horarioId, seat));
      if (!entry) {
        return { ok: false, reason: `La reserva del asiento ${seat} expiró o no existe` };
      }
      if (entry.holderId !== holderId) {
        return { ok: false, reason: `El asiento ${seat} está reservado por otro pasajero` };
      }
    }
    return { ok: true };
  }

  async getLocksForHorario(horarioId: number): Promise<Map<number, SeatLockInfo>> {
    const now = Date.now();
    this.purgeExpired(now);
    const map = new Map<number, SeatLockInfo>();
    const prefix = `${horarioId}:`;
    for (const [k, v] of this.locks.entries()) {
      if (k.startsWith(prefix)) {
        const seatNum = Number(k.slice(prefix.length));
        map.set(seatNum, {
          numeroAsiento: seatNum,
          holderId: v.holderId,
          ttlSeconds: Math.max(1, Math.ceil((v.expiresAt - now) / 1000)),
        });
      }
    }
    return map;
  }

  async checkRateLimit(key: string, maxAttempts: number, windowSeconds: number): Promise<boolean> {
    const now = Date.now();
    const entry = this.rateLimits.get(key);
    if (!entry || entry.expiresAt <= now) {
      this.rateLimits.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return true;
    }
    entry.count += 1;
    return entry.count <= maxAttempts;
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    this.locks.clear();
  }
}
