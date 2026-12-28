import type { ProspectEmailStatus } from "@prisma/client";
import type { VerificationSubChecks } from "@/modules/intelligence/verification-types";
import type { NormalizedVerificationResult } from "@/modules/intelligence/verification-types";
import type { VerificationProvider } from "./types";
import { stripSensitive } from "./types";
import { HttpStatusError, withRetries } from "./resilience";

export function mapHunterStatus(data: {
  status?: string;
  result?: string;
  score?: number;
  regexp?: boolean;
  gibberish?: boolean;
  disposable?: boolean;
  webmail?: boolean;
  mx_records?: boolean;
  smtp_server?: boolean;
  smtp_check?: boolean;
  accept_all?: boolean;
  block?: boolean;
  role?: boolean;
}): { status: ProspectEmailStatus; subChecks: VerificationSubChecks } {
  const raw = (data.status ?? data.result ?? "unknown").toLowerCase();
  const subChecks: VerificationSubChecks = {
    syntax: data.regexp !== false,
    domainExists: data.mx_records !== false,
    mx: data.mx_records === true,
    disposable: data.disposable === true,
    webmail: data.webmail === true,
    role: data.role === true,
    gibberish: data.gibberish === true,
    smtpConnect: data.smtp_server ?? null,
    mailboxExists: data.smtp_check ?? null,
    acceptAll: data.accept_all === true,
    blocked: data.block === true,
  };

  if (data.block) return { status: "UNKNOWN", subChecks };
  if (data.disposable) return { status: "DISPOSABLE", subChecks };
  if (raw === "disposable") return { status: "DISPOSABLE", subChecks };
  if (raw === "webmail") return { status: "WEBMAIL", subChecks };
  if (raw === "accept_all" || data.accept_all) return { status: "ACCEPT_ALL", subChecks };
  if (raw === "invalid") return { status: "INVALID", subChecks };
  if (raw === "valid") {
    if (data.role) return { status: "ROLE", subChecks };
    if (data.webmail) return { status: "WEBMAIL", subChecks };
    return { status: "VALID", subChecks };
  }
  return { status: "UNKNOWN", subChecks };
}

export class HunterProvider implements VerificationProvider {
  readonly name = "hunter";
  readonly costPerCheck = 1;

  constructor(private readonly apiKey: string) {}

  async health() {
    const url = `https://api.hunter.io/v2/account?api_key=${encodeURIComponent(this.apiKey)}`;
    const res = await fetch(url);
    if (!res.ok) {
      return { ok: false, message: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as {
      data?: { requests?: { credits?: { available?: number } } };
    };
    return {
      ok: true,
      credits: json.data?.requests?.credits?.available,
    };
  }

  async verify(email: string): Promise<NormalizedVerificationResult> {
    const json = await withRetries(async () => {
      const url = `https://api.hunter.io/v2/email-verifier?email=${encodeURIComponent(email)}&api_key=${encodeURIComponent(this.apiKey)}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new HttpStatusError(res.status, `Hunter ${res.status}`);
      }
      return res.json() as Promise<{ data?: Record<string, unknown> }>;
    });
    const data = (json.data ?? {}) as Parameters<typeof mapHunterStatus>[0] &
      Record<string, unknown>;
    const mapped = mapHunterStatus(data);
    return {
      status: mapped.status,
      subChecks: mapped.subChecks,
      score: typeof data.score === "number" ? data.score : null,
      raw: stripSensitive(data),
      costCredits: this.costPerCheck,
    };
  }
}
