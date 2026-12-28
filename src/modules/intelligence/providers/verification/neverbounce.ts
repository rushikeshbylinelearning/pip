import type { ProspectEmailStatus } from "@prisma/client";
import type { VerificationSubChecks } from "@/modules/intelligence/verification-types";
import type { NormalizedVerificationResult } from "@/modules/intelligence/verification-types";
import type { VerificationProvider } from "./types";
import { stripSensitive } from "./types";
import { HttpStatusError, withRetries } from "./resilience";

export function mapNeverBounceStatus(data: {
  result?: string;
  flags?: string[];
}): { status: ProspectEmailStatus; subChecks: VerificationSubChecks } {
  const raw = (data.result ?? "unknown").toLowerCase();
  const flags = new Set((data.flags ?? []).map((f) => f.toLowerCase()));
  const subChecks: VerificationSubChecks = {
    syntax: !flags.has("has_dns_issue"),
    domainExists: !flags.has("has_dns_issue"),
    mx: flags.has("has_dns") || flags.has("smtp_connectable") || raw !== "unknown",
    disposable: raw === "disposable",
    webmail: flags.has("free_email_host") || flags.has("free_email"),
    role: flags.has("role_account"),
    gibberish: false,
    smtpConnect: flags.has("smtp_connectable") ? true : null,
    mailboxExists: raw === "valid" ? true : raw === "invalid" ? false : null,
    acceptAll: raw === "catchall" || raw === "catch_all" || raw === "accept_all",
    blocked: flags.has("has_dns_issue"),
  };

  if (raw === "valid") {
    if (subChecks.role) return { status: "ROLE", subChecks };
    if (subChecks.webmail) return { status: "WEBMAIL", subChecks };
    return { status: "VALID", subChecks };
  }
  if (raw === "invalid") return { status: "INVALID", subChecks };
  if (raw === "disposable") return { status: "DISPOSABLE", subChecks };
  if (raw === "catchall" || raw === "catch_all" || raw === "accept_all") {
    return { status: "ACCEPT_ALL", subChecks };
  }
  return { status: "UNKNOWN", subChecks };
}

export class NeverBounceProvider implements VerificationProvider {
  readonly name = "neverbounce";
  readonly costPerCheck = 1;

  constructor(private readonly apiKey: string) {}

  async health() {
    const res = await fetch(
      `https://api.neverbounce.com/v4/account/info?key=${encodeURIComponent(this.apiKey)}`,
    );
    if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
    const json = (await res.json()) as {
      credits_info?: { paid_credits_remaining?: number };
    };
    return {
      ok: true,
      credits: json.credits_info?.paid_credits_remaining,
    };
  }

  async verify(email: string): Promise<NormalizedVerificationResult> {
    const json = await withRetries(async () => {
      const res = await fetch("https://api.neverbounce.com/v4/single/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: this.apiKey, email }),
      });
      if (!res.ok) throw new HttpStatusError(res.status, `NeverBounce ${res.status}`);
      return res.json() as Promise<Record<string, unknown>>;
    });
    const mapped = mapNeverBounceStatus({
      result: typeof json.result === "string" ? json.result : undefined,
      flags: Array.isArray(json.flags) ? (json.flags as string[]) : [],
    });
    return {
      status: mapped.status,
      subChecks: mapped.subChecks,
      score: null,
      raw: stripSensitive(json),
      costCredits: this.costPerCheck,
    };
  }
}
