import { extractDomain } from "@/lib/normalize";
import { isFreeEmailDomain } from "@/lib/free-email-domains";
import type { DedupWeights } from "./dedup-settings";
import { DEFAULT_DEDUP_WEIGHTS } from "./dedup-settings";
import {
  normalizeFullNameForDedup,
  normalizeTitleForDedup,
  orgNamesSimilar,
  similarNames,
} from "./name-dedup";

export type DedupReason = { rule: string; points: number; detail?: string };

export type DedupScoreResult = {
  score: number;
  reasons: DedupReason[];
  band: "ignore" | "possible" | "strong";
};

export type ProspectDedupProfile = {
  id?: string;
  normalizedFirst: string;
  normalizedLast: string;
  organizationId?: string | null;
  organizationName?: string | null;
  linkedinUrls?: string[];
  emails?: string[];
  city?: string | null;
  country?: string | null;
  title?: string | null;
};

export function pairIds(a: string, b: string): { prospectAId: string; prospectBId: string } {
  return a < b
    ? { prospectAId: a, prospectBId: b }
    : { prospectAId: b, prospectBId: a };
}

export function scoreProspectPair(
  left: ProspectDedupProfile,
  right: ProspectDedupProfile,
  weights: DedupWeights = DEFAULT_DEDUP_WEIGHTS,
): DedupScoreResult {
  const reasons: DedupReason[] = [];
  let score = 0;

  const linkedA = new Set((left.linkedinUrls ?? []).filter(Boolean));
  const linkedB = new Set((right.linkedinUrls ?? []).filter(Boolean));
  const emailA = new Set((left.emails ?? []).map((e) => e.toLowerCase()));
  const emailB = new Set((right.emails ?? []).map((e) => e.toLowerCase()));

  const sharedLinkedin = [...linkedA].find((u) => linkedB.has(u));
  if (sharedLinkedin) {
    reasons.push({
      rule: "same_linkedin",
      points: weights.sameLinkedin,
      detail: sharedLinkedin,
    });
    score += weights.sameLinkedin;
  }

  const sharedEmail = [...emailA].find((e) => emailB.has(e));
  if (sharedEmail) {
    reasons.push({ rule: "same_email", points: weights.sameEmail });
    score += weights.sameEmail;
  }

  const nameExact =
    normalizeFullNameForDedup(left.normalizedFirst, left.normalizedLast) ===
    normalizeFullNameForDedup(right.normalizedFirst, right.normalizedLast);

  const sameOrg =
    !!left.organizationId &&
    !!right.organizationId &&
    left.organizationId === right.organizationId;

  const nameSimilar = similarNames(
    left.normalizedFirst,
    left.normalizedLast,
    right.normalizedFirst,
    right.normalizedLast,
  );

  if (!nameExact && !nameSimilar) {
    const band = classifyBand(score, weights);
    return { score, reasons, band };
  }

  if (nameExact && sameOrg) {
    reasons.push({ rule: "same_name_same_org", points: weights.sameNameSameOrg });
    score += weights.sameNameSameOrg;
  } else if (nameSimilar && sameOrg) {
    reasons.push({
      rule: "similar_name_same_org",
      points: weights.similarNameSameOrg,
    });
    score += weights.similarNameSameOrg;
  }

  const domainsA = [...emailA]
    .map((e) => extractDomain(e))
    .filter((d): d is string => !!d && !isFreeEmailDomain(d));
  const domainsB = [...emailB]
    .map((e) => extractDomain(e))
    .filter((d): d is string => !!d && !isFreeEmailDomain(d));
  const sharedDomain = domainsA.find((d) => domainsB.includes(d));
  if (nameExact && sharedDomain) {
    reasons.push({
      rule: "same_name_same_domain",
      points: weights.sameNameSameDomain,
      detail: sharedDomain,
    });
    score += weights.sameNameSameDomain;
  }

  const locA = [left.city, left.country].filter(Boolean).join("|").toLowerCase();
  const locB = [right.city, right.country].filter(Boolean).join("|").toLowerCase();
  if (
    nameExact &&
    locA &&
    locB &&
    locA === locB
  ) {
    reasons.push({ rule: "same_name_same_location", points: weights.sameNameSameLocation });
    score += weights.sameNameSameLocation;
  }

  if (
    nameExact &&
    left.organizationName &&
    right.organizationName &&
    orgNamesSimilar(left.organizationName, right.organizationName)
  ) {
    reasons.push({ rule: "similar_org_same_name", points: weights.similarOrgSameName });
    score += weights.similarOrgSameName;
  }

  const titleA = normalizeTitleForDedup(left.title);
  const titleB = normalizeTitleForDedup(right.title);
  if (nameExact && titleA && titleB && titleA === titleB) {
    reasons.push({ rule: "same_title_same_name", points: weights.sameTitleSameName });
    score += weights.sameTitleSameName;
  }

  if (
    sameOrg &&
    linkedA.size > 0 &&
    linkedB.size > 0 &&
    !sharedLinkedin
  ) {
    reasons.push({
      rule: "different_linkedin_same_org",
      points: weights.differentLinkedinSameOrg,
    });
    score += weights.differentLinkedinSameOrg;
  }

  const orgDiff =
    left.organizationId &&
    right.organizationId &&
    left.organizationId !== right.organizationId;
  if (
    orgDiff &&
    domainsA.length > 0 &&
    domainsB.length > 0 &&
    !domainsA.some((d) => domainsB.includes(d))
  ) {
    reasons.push({
      rule: "different_domain_different_org",
      points: weights.differentDomainDifferentOrg,
    });
    score += weights.differentDomainDifferentOrg;
  }

  const band = classifyBand(score, weights);
  return { score, reasons, band };
}

function classifyBand(
  score: number,
  weights: DedupWeights,
): DedupScoreResult["band"] {
  if (score >= weights.strongThreshold) return "strong";
  if (score >= weights.possibleThreshold) return "possible";
  return "ignore";
}