import { hasMiddleName, isNonLatinName } from "@/modules/intelligence/scoring";

const PARTICLES = [
  "al",
  "el",
  "bin",
  "binti",
  "bint",
  "abdul",
  "abd",
  "van",
  "von",
  "de",
  "del",
  "della",
  "da",
  "dos",
  "di",
  "ibn",
  "abu",
];

const HONORIFICS = [
  "dr",
  "doctor",
  "mr",
  "mrs",
  "ms",
  "miss",
  "prof",
  "professor",
  "sheikh",
  "shaykh",
  "eng",
  "engineer",
  "sir",
  "lord",
];

export type AiTrigger =
  | "NAME_INTERPRETATION"
  | "CONFLICTING_EVIDENCE"
  | "DOMAIN_RESOLUTION";

export type DomainHint = {
  domain: string;
  type: string;
  isCurrent: boolean;
  emailCount: number;
};

export function nameNeedsAi(first: string, last: string): boolean {
  const f = first.trim();
  const l = last.trim();
  if (!f || !l) return false;
  if (hasMiddleName(f) || hasMiddleName(l)) return true;
  if (isNonLatinName(f, l)) return true;
  if (isInitialsOnly(f) || isInitialsOnly(l)) return true;
  if (hasParticle(`${f} ${l}`)) return true;
  if (hasHonorific(f) || hasHonorific(l)) return true;
  if (possiblySwapped(f, l)) return true;
  return false;
}

export function isInitialsOnly(part: string): boolean {
  const t = part.trim();
  if (/^[A-Za-z]\.?$/.test(t)) return true;
  if (/^[A-Za-z](?:\s|\.)+[A-Za-z]\.?$/.test(t)) return true;
  return false;
}

export function hasParticle(name: string): boolean {
  const tokens = name.toLowerCase().split(/[\s'-]+/).filter(Boolean);
  return tokens.some((t) => PARTICLES.includes(t));
}

export function hasHonorific(name: string): boolean {
  const first = name.trim().split(/\s+/)[0]?.replace(/\./g, "").toLowerCase() ?? "";
  return HONORIFICS.includes(first);
}

export function possiblySwapped(first: string, last: string): boolean {
  const f = first.trim();
  const l = last.trim();
  if (l.split(/\s+/).length >= 2 && f.split(/\s+/).length === 1 && f.length <= 3) {
    return true;
  }
  return false;
}

export function conflictingPatternsNeedAi(input: {
  conflicted: boolean;
  statuses: string[];
}): boolean {
  if (input.conflicted) return true;
  return input.statuses.some((s) => s === "WEAK" || s === "CONFLICTED");
}

export function domainResolutionNeedAi(input: {
  currentDomains: DomainHint[];
  websiteHost?: string | null;
}): boolean {
  const current = input.currentDomains.filter((d) => d.isCurrent);
  if (current.length > 1) return true;
  const emailDomains = current.filter(
    (d) => d.type === "PRIMARY_EMAIL" || d.type === "SECONDARY_EMAIL",
  );
  const host = input.websiteHost?.replace(/^www\./, "").toLowerCase() ?? "";
  if (host && emailDomains.length && !emailDomains.some((d) => d.domain === host)) {
    return true;
  }
  return false;
}

export function detectAiTriggers(input: {
  first: string;
  last: string;
  conflicted: boolean;
  patternStatuses: string[];
  currentDomains: DomainHint[];
  websiteHost?: string | null;
}): AiTrigger[] {
  const out: AiTrigger[] = [];
  if (nameNeedsAi(input.first, input.last)) out.push("NAME_INTERPRETATION");
  if (
    conflictingPatternsNeedAi({
      conflicted: input.conflicted,
      statuses: input.patternStatuses,
    })
  ) {
    out.push("CONFLICTING_EVIDENCE");
  }
  if (
    domainResolutionNeedAi({
      currentDomains: input.currentDomains,
      websiteHost: input.websiteHost,
    })
  ) {
    out.push("DOMAIN_RESOLUTION");
  }
  return out;
}
