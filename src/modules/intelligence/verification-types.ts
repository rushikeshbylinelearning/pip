import type { ProspectEmailStatus } from "@prisma/client";

export const EMAIL_STATUSES: ProspectEmailStatus[] = [
  "UNVERIFIED",
  "LIKELY",
  "VALID",
  "CONFIRMED",
  "ACCEPT_ALL",
  "WEBMAIL",
  "DISPOSABLE",
  "ROLE",
  "UNKNOWN",
  "INVALID",
  "BOUNCED",
];

export type VerificationSubChecks = {
  syntax?: boolean;
  domainExists?: boolean;
  mx?: boolean;
  disposable?: boolean;
  webmail?: boolean;
  role?: boolean;
  gibberish?: boolean;
  smtpConnect?: boolean | null;
  mailboxExists?: boolean | null;
  acceptAll?: boolean;
  blocked?: boolean;
};

export type NormalizedVerificationResult = {
  status: ProspectEmailStatus;
  subChecks: VerificationSubChecks;
  score: number | null;
  raw: Record<string, unknown>;
  costCredits: number;
};

export type VerificationAttemptKind = "local" | "provider" | "human" | "delivery";

export type StatusAttempt = {
  kind: VerificationAttemptKind;
  result: ProspectEmailStatus;
  createdAt: Date;
};

const HUMAN_KINDS: VerificationAttemptKind[] = ["human", "delivery"];

function contradictsConfirmed(status: ProspectEmailStatus): boolean {
  return (
    status === "INVALID" ||
    status === "BOUNCED" ||
    status === "DISPOSABLE"
  );
}

function contradictsBounced(status: ProspectEmailStatus): boolean {
  return status === "VALID" || status === "CONFIRMED";
}

/**
 * Latest meaningful result: provider beats local; CONFIRMED/BOUNCED from
 * humans or bounce data beat both unless newer evidence contradicts them.
 */
export function resolveEmailStatus(
  attempts: StatusAttempt[],
  fallback: ProspectEmailStatus = "UNVERIFIED",
): ProspectEmailStatus {
  const ordered = [...attempts].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  let status = fallback;
  let lastHuman: { result: ProspectEmailStatus; at: Date } | null = null;

  for (const attempt of ordered) {
    if (HUMAN_KINDS.includes(attempt.kind)) {
      status = attempt.result;
      if (attempt.result === "CONFIRMED" || attempt.result === "BOUNCED") {
        lastHuman = { result: attempt.result, at: attempt.createdAt };
      }
      continue;
    }

    if (lastHuman && attempt.createdAt > lastHuman.at) {
      if (lastHuman.result === "CONFIRMED" && !contradictsConfirmed(attempt.result)) {
        continue;
      }
      if (lastHuman.result === "BOUNCED" && !contradictsBounced(attempt.result)) {
        continue;
      }
    }

    if (attempt.kind === "local") {
      if (status === "VALID" || status === "CONFIRMED" || status === "BOUNCED") {
        if (
          attempt.result === "INVALID" ||
          attempt.result === "DISPOSABLE"
        ) {
          status = attempt.result;
        }
        continue;
      }
      if (attempt.result === "VALID" || attempt.result === "CONFIRMED") {
        continue;
      }
      status = attempt.result;
      continue;
    }

    status = attempt.result;
  }

  return status;
}

export function providerBeatsLocal(
  provider: ProspectEmailStatus,
  local: ProspectEmailStatus,
): ProspectEmailStatus {
  return resolveEmailStatus([
    { kind: "local", result: local, createdAt: new Date(0) },
    { kind: "provider", result: provider, createdAt: new Date(1) },
  ]);
}
