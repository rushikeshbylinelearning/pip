import type { EmailCandidateLabel } from "@prisma/client";

export type ScoreDimensions = {
  patternStrength: number | null;
  domainConfidence: number | null;
  identityMatch: number | null;
  evidenceQuality: number | null;
  aiAssessment: number | null;
  verificationResult: number | null;
};

export type ScoringWeights = {
  pattern: number;
  domain: number;
  identity: number;
  evidence: number;
  ai: number;
};

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  pattern: 0.4,
  domain: 0.15,
  identity: 0.2,
  evidence: 0.25,
  ai: 0.1,
};

export const DEFAULT_LIKELY_THRESHOLD = 70;
export const DEFAULT_POSSIBLE_THRESHOLD = 40;

export function labelFromPlausibility(
  score: number,
  likelyThreshold = DEFAULT_LIKELY_THRESHOLD,
  possibleThreshold = DEFAULT_POSSIBLE_THRESHOLD,
): EmailCandidateLabel {
  if (score >= likelyThreshold) return "LIKELY";
  if (score >= possibleThreshold) return "POSSIBLE";
  return "LOW";
}

/** STALE ×0.5, CONFLICTED capped at 0.5 */
export function patternStrengthScore(input: {
  recentConfidence: number;
  status: "ACTIVE" | "WEAK" | "STALE" | "CONFLICTED" | string;
}): number {
  let v = clamp01(input.recentConfidence);
  if (input.status === "STALE") v *= 0.5;
  if (input.status === "CONFLICTED") v = Math.min(v, 0.5);
  return v;
}

export function domainConfidenceScore(input: {
  isCurrent: boolean;
  type: string;
  hasMx: boolean | null;
  hasEvidence: boolean;
}): number {
  let v = 0.2;
  if (input.isCurrent) v += 0.25;
  if (input.type === "PRIMARY_EMAIL") v += 0.25;
  else if (input.type === "SECONDARY_EMAIL" || input.type === "REGIONAL") v += 0.15;
  else if (input.type === "LEGACY" || input.type === "WEBSITE_ONLY") v += 0.05;
  if (input.hasMx) v += 0.2;
  if (input.hasEvidence) v += 0.1;
  return clamp01(v);
}

export function identityMatchScore(input: {
  first: string;
  last: string;
  localPart: string;
  hasMiddleName: boolean;
  nonLatin: boolean;
  sameOrgInitialLastCount: number;
  pattern: string;
}): number {
  let v = 1;
  if (input.hasMiddleName) v -= 0.2;
  if (input.nonLatin) v -= 0.25;
  if (input.sameOrgInitialLastCount >= 2 && isInitialsPattern(input.pattern)) {
    v -= 0.35;
  }
  const expected = input.localPart.toLowerCase();
  if (!expected) v -= 0.3;
  return clamp01(v);
}

function isInitialsPattern(pattern: string): boolean {
  return pattern === "flast" || pattern === "f.last" || pattern === "lfirst" || pattern === "l.first";
}

export function evidenceQualityScore(input: {
  sampleSize: number;
  recentSampleSize: number;
  confirmedOrValidShare: number;
}): number {
  const size = Math.min(input.sampleSize / 20, 1) * 0.45;
  const recency =
    input.sampleSize > 0
      ? Math.min(input.recentSampleSize / Math.max(input.sampleSize, 1), 1) * 0.3
      : 0;
  const quality = clamp01(input.confirmedOrValidShare) * 0.25;
  return clamp01(size + recency + quality);
}

export function verificationResultScore(
  status: string | null | undefined,
): number | null {
  if (!status) return null;
  if (status === "VALID" || status === "CONFIRMED") return 1;
  if (status === "ACCEPT_ALL") return 0.5;
  if (status === "UNKNOWN") return 0.4;
  if (status === "INVALID" || status === "BOUNCED" || status === "DISPOSABLE") {
    return 0;
  }
  return null;
}

/**
 * Weighted mean of non-null dimensions excluding verificationResult.
 * AI weight applies only when aiAssessment is present.
 */
export function computePlausibility(
  scores: ScoreDimensions,
  weights: ScoringWeights = DEFAULT_SCORING_WEIGHTS,
): number {
  const parts: Array<{ value: number; weight: number }> = [];
  if (scores.patternStrength != null) {
    parts.push({ value: scores.patternStrength, weight: weights.pattern });
  }
  if (scores.domainConfidence != null) {
    parts.push({ value: scores.domainConfidence, weight: weights.domain });
  }
  if (scores.identityMatch != null) {
    parts.push({ value: scores.identityMatch, weight: weights.identity });
  }
  if (scores.evidenceQuality != null) {
    parts.push({ value: scores.evidenceQuality, weight: weights.evidence });
  }
  if (scores.aiAssessment != null) {
    parts.push({ value: scores.aiAssessment, weight: weights.ai });
  }
  if (!parts.length) return 0;
  const wsum = parts.reduce((s, p) => s + p.weight, 0) || 1;
  const mean = parts.reduce((s, p) => s + p.value * p.weight, 0) / wsum;
  return Math.round(100 * clamp01(mean));
}

export function hasLatinLetters(name: string): boolean {
  return /[a-z]/i.test(name);
}

export function isNonLatinName(first: string, last: string): boolean {
  const combined = `${first} ${last}`;
  if (!combined.trim()) return false;
  if (/[^\u0000-\u024F\s'.-]/.test(combined) && !hasLatinLetters(combined)) {
    return true;
  }
  return /[^\u0000-\u024F\s'.-]/.test(combined) && !/[a-z]{2,}/i.test(combined);
}

export function hasMiddleName(first: string): boolean {
  return first.trim().split(/\s+/).length > 1;
}

export function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function suggestedLikelyThreshold(
  likelyHitRate: number,
  current = DEFAULT_LIKELY_THRESHOLD,
): number | null {
  if (likelyHitRate >= 0.7) return null;
  return Math.min(95, current + 5);
}

/** Collision: address already belongs to another prospect → LOW. */
export function applyTakenCollision(
  plausibility: number,
  possibleThreshold = DEFAULT_POSSIBLE_THRESHOLD,
): { plausibility: number; label: EmailCandidateLabel } {
  return {
    label: "LOW",
    plausibility: Math.min(plausibility, Math.max(0, possibleThreshold - 1)),
  };
}
