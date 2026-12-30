/**
 * Temporary performance instrumentation. Remove after measurement.
 * Kept free of top-level Next.js imports so worker/scripts can load Prisma.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";

export type TimingStore = {
  method: string;
  path: string;
  start: number;
  dbMs: number;
  queryCount: number;
  authMs: number | null;
};

export const timingAls = new AsyncLocalStorage<TimingStore>();

const LOG_DIR = path.join(process.cwd(), "logs");

function ensureLogDir() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

export function addDbMs(ms: number) {
  const store = timingAls.getStore();
  if (!store) return;
  store.dbMs += ms;
  store.queryCount += 1;
}

export function appendLog(file: string, line: string) {
  try {
    ensureLogDir();
    fs.appendFileSync(path.join(LOG_DIR, file), line);
  } catch {
    // ignore logging failures during measurement
  }
}

export async function beginApiTiming() {
  if (timingAls.getStore()) return;

  let method = "?";
  let reqPath = "?";
  let authMs: number | null = null;
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    method = h.get("x-pip-method") ?? "?";
    reqPath = h.get("x-pip-path") ?? "?";
    const raw = h.get("x-pip-auth-ms");
    if (raw != null && raw !== "") authMs = Number(raw);
  } catch {
    // headers() unavailable outside a request
  }

  const store: TimingStore = {
    method,
    path: reqPath,
    start: performance.now(),
    dbMs: 0,
    queryCount: 0,
    authMs,
  };
  timingAls.enterWith(store);

  try {
    const { after } = await import("next/server");
    after(() => {
      const total = performance.now() - store.start;
      appendLog(
        "api-timing.log",
        `${new Date().toISOString()} ${store.method} ${store.path} total=${total.toFixed(1)}ms db=${store.dbMs.toFixed(1)}ms queries=${store.queryCount} auth=${store.authMs ?? "n/a"}ms\n`,
      );
    });
  } catch {
    // after() unavailable outside Next request context
  }
}
