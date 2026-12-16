import { randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';

type ExchangeEntry = { userId: number; expiresAt: number };

const TTL_MS = 60_000;

/** 프로세스 메모리에 두는 1회용 코드. 재시작되면 사라지며 다른 인스턴스와 공유하지 않는다. */
@Injectable()
export class OAuthExchangeStore {
  private readonly codes = new Map<string, ExchangeEntry>();

  issue(userId: number, now = Date.now()): string {
    this.sweep(now);
    const code = randomBytes(32).toString('hex');
    this.codes.set(code, { userId, expiresAt: now + TTL_MS });
    return code;
  }

  /** 없거나, 만료됐거나, 이미 쓴 코드는 null. 조회와 동시에 폐기한다. */
  consume(code: string, now = Date.now()): number | null {
    const entry = this.codes.get(code);
    this.codes.delete(code);
    if (!entry || entry.expiresAt < now) return null;
    return entry.userId;
  }

  private sweep(now: number) {
    for (const [code, entry] of this.codes) {
      if (entry.expiresAt < now) this.codes.delete(code);
    }
  }
}
