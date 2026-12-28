export class TokenBucket {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private readonly ratePerSec: number,
    private readonly burst: number,
  ) {
    this.tokens = burst;
    this.lastRefill = Date.now();
  }

  tryTake(): boolean {
    this.refill();
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  async take(maxWaitMs = 5_000): Promise<boolean> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      if (this.tryTake()) return true;
      await sleep(50);
    }
    return false;
  }

  private refill() {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.burst, this.tokens + elapsed * this.ratePerSec);
    this.lastRefill = now;
  }
}

type BreakerState = {
  failures: number;
  openUntil: number;
};

export class CircuitBreaker {
  private readonly states = new Map<string, BreakerState>();

  constructor(
    private readonly threshold = 5,
    private readonly coolMs = 10 * 60 * 1000,
  ) {}

  isOpen(name: string, now = Date.now()): boolean {
    const s = this.states.get(name);
    if (!s) return false;
    if (s.openUntil && now < s.openUntil) return true;
    if (s.openUntil && now >= s.openUntil) {
      this.states.set(name, { failures: 0, openUntil: 0 });
    }
    return false;
  }

  recordSuccess(name: string) {
    this.states.set(name, { failures: 0, openUntil: 0 });
  }

  recordFailure(name: string, now = Date.now()) {
    const s = this.states.get(name) ?? { failures: 0, openUntil: 0 };
    const failures = s.failures + 1;
    const openUntil = failures >= this.threshold ? now + this.coolMs : 0;
    this.states.set(name, { failures, openUntil });
  }

  remainingMs(name: string, now = Date.now()): number {
    const s = this.states.get(name);
    if (!s?.openUntil) return 0;
    return Math.max(0, s.openUntil - now);
  }
}

export const sharedCircuitBreaker = new CircuitBreaker();
export const sharedBuckets = new Map<string, TokenBucket>();

export function bucketFor(name: string, ratePerSec = 5, burst = 10): TokenBucket {
  const existing = sharedBuckets.get(name);
  if (existing) return existing;
  const b = new TokenBucket(ratePerSec, burst);
  sharedBuckets.set(name, b);
  return b;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetries<T>(
  fn: () => Promise<T>,
  options?: {
    retries?: number;
    isRetryable?: (err: unknown) => boolean;
    backoffMs?: number;
  },
): Promise<T> {
  const retries = options?.retries ?? 3;
  const backoff = options?.backoffMs ?? 400;
  const isRetryable = options?.isRetryable ?? defaultRetryable;
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i === retries || !isRetryable(err)) throw err;
      await sleep(backoff * 2 ** i);
    }
  }
  throw lastErr;
}

export function defaultRetryable(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = "status" in err ? Number((err as { status: unknown }).status) : NaN;
  if (status === 429) return true;
  if (status >= 500 && status < 600) return true;
  return false;
}

export class HttpStatusError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpStatusError";
  }
}
