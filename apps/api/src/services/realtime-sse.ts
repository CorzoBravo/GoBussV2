import { EventEmitter } from 'node:events';
import type Redis from 'ioredis';

export interface SeatChangeEvent {
  horarioId: number;
  tipo: 'RESERVED' | 'RELEASED' | 'PURCHASED' | 'CANCELLED' | 'BOARDED';
  asientos: number[];
  timestamp: string;
}

export class RealtimeHub {
  private emitter = new EventEmitter();
  private pub?: Redis;
  private sub?: Redis;
  private readonly CHANNEL = 'gobuss:seat-events';

  constructor(redisPub?: Redis, redisSub?: Redis) {
    this.emitter.setMaxListeners(500);
    if (redisPub && redisSub) {
      this.pub = redisPub;
      this.sub = redisSub;
      this.sub.subscribe(this.CHANNEL).catch(() => {});
      this.sub.on('message', (channel, message) => {
        if (channel === this.CHANNEL) {
          try {
            const event = JSON.parse(message) as SeatChangeEvent;
            this.emitter.emit(`horario:${event.horarioId}`, event);
          } catch {
            // ignorar mensajes malformados
          }
        }
      });
    }
  }

  async publish(event: SeatChangeEvent): Promise<void> {
    if (this.pub) {
      await this.pub.publish(this.CHANNEL, JSON.stringify(event));
    } else {
      this.emitter.emit(`horario:${event.horarioId}`, event);
    }
  }

  subscribe(horarioId: number, listener: (event: SeatChangeEvent) => void): () => void {
    const channel = `horario:${horarioId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }

  async close(): Promise<void> {
    if (this.sub) await this.sub.quit();
    if (this.pub) await this.pub.quit();
  }
}
