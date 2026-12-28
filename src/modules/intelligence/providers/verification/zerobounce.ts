import type { ProspectEmailStatus } from "@prisma/client";
import type { VerificationSubChecks } from "@/modules/intelligence/verification-types";
import type { NormalizedVerificationResult } from "@/modules/intelligence/verification-types";
import type { VerificationProvider } from "./types";
import { stripSensitive } from "./types";
import { HttpStatusError, withRetries } from "./resilience";

export function mapZeroBounceStatus(data: {
  status?: string;
  sub_status?: string;
  mx_found?: string | boolean;
  smtp_provider?: string;
  free_email?: boolean;
  did_you_mean?: string | null;
}): { status: ProspectEmailStatus; subChecks: VerificationSubChecks } {
  const raw = (data.status ?? "unknown").toLowerCase();
  const sub = (data.sub_status ?? "").toLowerCase();
  const mx =
    data.mx_found === true ||
    data.mx_found === "true" ||
    data.mx_found === "1";
  const subChecks: VerificationSubChecks = {
    syntax: raw !== "invalid" || sub !== "failed_syntax_check",
    domainExists: mx,
    mx,
    disposable: raw === "do_not_mail" && sub === "disposable",
    webmail: data.free_email === true,
    role: sub === "role_based" || sub === "role",
    gibberish: false,
    smtpConnect: raw === "unknown" && sub === "server_unavailable" ? false : true,
    mailboxExists: raw === "valid" ? true : raw === "invalid" ? false : null,
    acceptAll: raw === "catch-all" || raw === "catch_all" || raw === "catchall",
    blocked: sub === "greylisted" || sub === "antispam_system",
  };

  if (raw === "valid") {
    if (subChecks.role) return { status: "ROLE", subChecks };
    if (subChecks.webmail) return { status: "WEBMAIL", subChecks };
    return { status: "VALID", subChecks };
  }
  if (raw === "invalid") return { status: "INVALID", subChecks };
  if (raw === "catch-all" || raw === "catch_all" || raw === "catchall") {
    return { status: "ACCEPT_ALL", subChecks };
  }
  if (raw === "do_not_mail") {
    if (sub === "disposable") return { status: "DISPOSABLE", subChecks };
    if (sub === "role_based") return { status: "ROLE", subChecks };
    return { status: "INVALID", subChecks };
  }
  if (raw === "spamtrap" || raw === "abuse") return { status: "INVALID", subChecks };
  return { status: "UNKNOWN", subChecks };
}

export class ZeroBounceProvider implements VerificationProvider {
  readonly name = "zerobounce";
  readonly costPerCheck = 1;

  constructor(private readonly apiKey: string) {}

  async health() {
    const url = `https://api.zerobounce.net/v2/getcredits?api_key=${encodeURIComponent(this.apiKey)}`;
    const res = await fetch(url);
    if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
    const json = (await res.json()) as { Credits?: string | number };
    const credits = Number(json.Credits);
    return { ok: true, credits: Number.isFinite(credits) ? credits : undefined };
  }

  async verify(email: string): Promise<NormalizedVerificationResult> {
    const json = await withRetries(async () => {
      const url = `https://api.zerobounce.net/v2/validate?api_key=${encodeURIComponent(this.apiKey)}&email=${encodeURIComponent(email)}`;
      const res = await fetch(url);
      if (!res.ok) throw new HttpStatusError(res.status, `ZeroBounce ${res.status}`);
      return res.json() as Promise<Record<string, unknown>>;
    });
    const mapped = mapZeroBounceStatus(json);
    return {
      status: mapped.status,
      subChecks: mapped.subChecks,
      score: null,
      raw: stripSensitive(json),
      costCredits: this.costPerCheck,
    };
  }
}
