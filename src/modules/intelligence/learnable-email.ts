import type { ProspectEmailProvenance, ProspectEmailSource, ProspectEmailStatus } from "@prisma/client";

/** Guessed addresses must not train patterns unless a mailbox or person confirmed them. */
export function isLearnableEmail(email: {
  source: ProspectEmailSource | string;
  status: ProspectEmailStatus | string;
  provenance?: ProspectEmailProvenance | string | null;
}): boolean {
  if (email.status === "CONFIRMED" || email.status === "VALID") return true;
  if (email.source === "CONFIRMED") return true;
  if (email.source === "GENERATED") return false;
  if (email.provenance === "PATTERN_INFERRED" || email.provenance === "PROVIDER_FOUND") {
    return false;
  }
  return true;
}

export function isSubdomainOf(emailDomain: string, parentDomain: string): boolean {
  const child = emailDomain.trim().toLowerCase();
  const parent = parentDomain.trim().toLowerCase();
  return Boolean(child && parent && child !== parent && child.endsWith(`.${parent}`));
}

export const SUBDOMAIN_EVIDENCE_WEIGHT = 0.5;
export const GLOBAL_DOMAIN_WEIGHT_CAP = 5;
