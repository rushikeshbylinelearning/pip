import { FORBIDDEN_PAYLOAD_KEYS } from "./types";

const FORBIDDEN = new Set<string>(FORBIDDEN_PAYLOAD_KEYS);

export function assertMinimisedPayload(value: unknown, path = "$"): string[] {
  const violations: string[] = [];
  walk(value, path, violations);
  return violations;
}

function walk(value: unknown, path: string, violations: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => walk(v, `${path}[${i}]`, violations));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [k, v] of Object.entries(value)) {
    const lower = k.toLowerCase();
    if (FORBIDDEN.has(lower)) {
      violations.push(`${path}.${k}`);
      continue;
    }
    if (typeof v === "string" && looksLikeFullEmailOfOther(k, v)) {
      violations.push(`${path}.${k}`);
      continue;
    }
    walk(v, `${path}.${k}`, violations);
  }
}

function looksLikeFullEmailOfOther(key: string, value: string): boolean {
  if (key === "suggestedDomain" || key === "domain") return false;
  if (key.toLowerCase().includes("email") && /@/.test(value) && value.includes(".")) {
    return true;
  }
  return false;
}

export function sanitiseForLlm<T>(value: T): T {
  return strip(value) as T;
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN.has(k.toLowerCase())) continue;
    out[k] = strip(v);
  }
  return out;
}

export function anonymiseLocalPart(local: string): string {
  return local.replace(/[a-z]{2,}/gi, "name");
}
