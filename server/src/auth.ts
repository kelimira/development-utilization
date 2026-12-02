import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

const KEYLEN = 64;
const scryptAsync = (pw: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> =>
  new Promise((res, rej) => scrypt(pw, salt, KEYLEN, { N: n, r, p, maxmem: 128 * n * r * 2 }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(pw, salt, 16384, 8, 1);
  return `scrypt$16384$8$1$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [, n, r, p, salt, hash] = stored.split('$');
  if (!n || !r || !p || !salt || !hash) return false;
  const want = Buffer.from(hash, 'hex');
  const got = await scryptAsync(pw, Buffer.from(salt, 'hex'), Number(n), Number(r), Number(p));
  return want.length === got.length && timingSafeEqual(want, got);
}

export const IDLE_MS = 8 * 3_600_000;
export const ABSOLUTE_MS = 24 * 3_600_000;
const sha = (t: string): string => createHash('sha256').update(t).digest('hex');

export class Sessions {
  constructor(private readonly db: DatabaseSync, private readonly now: () => number) {}

  create(): string {
    const token = randomBytes(32).toString('base64url');
    const t = this.now();
    this.db.prepare('INSERT INTO sessions (token_hash, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?)').run(sha(token), t, t, t + ABSOLUTE_MS);
    return token;
  }

  validate(token: string | undefined): boolean {
    if (!token) return false;
    const h = sha(token);
    const row = this.db.prepare('SELECT last_seen_at AS seen, expires_at AS exp FROM sessions WHERE token_hash = ?').get(h) as { seen: number; exp: number } | undefined;
    const t = this.now();
    if (!row) return false;
    if (t >= row.exp || t - row.seen >= IDLE_MS) {
      this.destroy(token);
      return false;
    }
    this.db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(t, h);
    return true;
  }

  destroy(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
  }

  purge(): void {
    const t = this.now();
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR last_seen_at <= ?').run(t, t - IDLE_MS);
  }
}
