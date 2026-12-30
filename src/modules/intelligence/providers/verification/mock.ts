import type { ProspectEmailStatus } from "@prisma/client";
import type { VerificationProvider } from "./types";
import type { NormalizedVerificationResult } from "@/modules/intelligence/verification-types";
import { extractDomain } from "@/lib/normalize";

export class MockProvider implements VerificationProvider {
  readonly name = "mock";
  readonly costPerCheck = 1;

  constructor(
    private readonly map: Record<string, ProspectEmailStatus> = {},
  ) {}

  async health() {
    return { ok: true, message: "Mock provider", credits: 9999 };
  }

  async verify(email: string): Promise<NormalizedVerificationResult> {
    const lower = email.trim().toLowerCase();
    const domain = extractDomain(lower) ?? "";
    const local = lower.split("@")[0] ?? "";
    const status: ProspectEmailStatus =
      this.map[lower] ??
      this.map[domain] ??
      infer(local, domain);

    const acceptAll = status === "ACCEPT_ALL";
    const mailboxExists =
      status === "VALID" ? true : status === "INVALID" ? false : null;

    return {
      status,
      subChecks: {
        syntax: true,
        domainExists: true,
        mx: true,
        disposable: status === "DISPOSABLE",
        webmail: status === "WEBMAIL",
        role: status === "ROLE",
        gibberish: false,
        smtpConnect: true,
        mailboxExists,
        acceptAll,
        blocked: false,
      },
      score:
        status === "VALID" ? 95 : status === "INVALID" ? 10 : status === "ACCEPT_ALL" ? 50 : 40,
      raw: { mock: true, email: lower },
      costCredits: this.costPerCheck,
    };
  }
}

function infer(local: string, domain: string): ProspectEmailStatus {
  if (domain.includes("catchall") || domain.includes("accept-all") || domain.includes("acceptall")) {
    return "ACCEPT_ALL";
  }
  if (local === "invalid" || local === "fake" || local.startsWith("nope")) {
    return "INVALID";
  }
  if (local === "unknown" || local === "timeout") {
    return "UNKNOWN";
  }
  if (local === "role" || local === "info") {
    return "ROLE";
  }
  return "VALID";
}

export const defaultMockProvider = new MockProvider();
