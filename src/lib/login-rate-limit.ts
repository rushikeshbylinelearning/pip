const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

type Entry = {
  count: number;
  windowStart: number;
};

const attemptsByEmail = new Map<string, Entry>();

export function isLoginRateLimited(email: string): boolean {
  const key = email.trim().toLowerCase();
  const now = Date.now();
  const entry = attemptsByEmail.get(key);

  if (!entry || now - entry.windowStart >= WINDOW_MS) {
    return false;
  }

  return entry.count >= MAX_ATTEMPTS;
}

export function recordFailedLogin(email: string): void {
  const key = email.trim().toLowerCase();
  const now = Date.now();
  const entry = attemptsByEmail.get(key);

  if (!entry || now - entry.windowStart >= WINDOW_MS) {
    attemptsByEmail.set(key, { count: 1, windowStart: now });
    return;
  }

  entry.count += 1;
}

export function clearLoginAttempts(email: string): void {
  attemptsByEmail.delete(email.trim().toLowerCase());
}