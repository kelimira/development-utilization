export class Lru<V> {
  private m = new Map<string, V>();
  constructor(private readonly max: number) {}
  get(k: string): V | undefined {
    const v = this.m.get(k);
    if (v !== undefined) {
      this.m.delete(k);
      this.m.set(k, v);
    }
    return v;
  }
  set(k: string, v: V): void {
    this.m.delete(k);
    this.m.set(k, v);
    if (this.m.size > this.max) {
      const oldest = this.m.keys().next();
      if (!oldest.done) this.m.delete(oldest.value);
    }
  }
  get size(): number {
    return this.m.size;
  }
}

export type LimiterOpts = { perIpMax?: number; globalFailMax?: number; keys?: number };

export class LoginLimiter {
  private readonly perIp: Lru<number[]>;
  private readonly ipMax: number;
  private readonly globalMax: number;
  private failures: number[] = [];

  constructor(private readonly now: () => number, opts: LimiterOpts = {}) {
    this.perIp = new Lru(opts.keys ?? 10_000);
    this.ipMax = opts.perIpMax ?? 5;
    this.globalMax = opts.globalFailMax ?? 20;
  }

  /** Records an attempt; returns false when the caller must answer 429. */
  allow(ip: string): boolean {
    const t = this.now();
    this.failures = this.failures.filter((x) => t - x < 60_000);
    if (this.failures.length >= this.globalMax) return false;
    const hits = (this.perIp.get(ip) ?? []).filter((x) => t - x < 60_000);
    if (hits.length >= this.ipMax) {
      this.perIp.set(ip, hits);
      return false;
    }
    hits.push(t);
    this.perIp.set(ip, hits);
    return true;
  }

  recordFailure(): void {
    this.failures.push(this.now());
  }

  get trackedKeys(): number {
    return this.perIp.size;
  }
}
