import type { NormalizedVerificationResult } from "@/modules/intelligence/verification-types";

export type { NormalizedVerificationResult };

export interface VerificationProvider {
  readonly name: string;
  readonly costPerCheck: number;
  verify(email: string): Promise<NormalizedVerificationResult>;
  verifyBatch?(emails: string[]): Promise<NormalizedVerificationResult[]>;
  health(): Promise<{ ok: boolean; message?: string; credits?: number }>;
}

export const SENSITIVE_RAW_KEYS = [
  "api_key",
  "apiKey",
  "key",
  "secret",
  "token",
  "password",
  "authorization",
];

export function stripSensitive(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SENSITIVE_RAW_KEYS.includes(k.toLowerCase()) || SENSITIVE_RAW_KEYS.includes(k)) {
      continue;
    }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = stripSensitive(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}
