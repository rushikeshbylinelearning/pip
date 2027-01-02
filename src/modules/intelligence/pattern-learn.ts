import type { PatternTemplate } from "@/modules/intelligence/patterns";
import { bayesianConfidence } from "@/modules/intelligence/patterns";
import type { EmailPatternStatus } from "@prisma/client";

export const RECENT_EVIDENCE_MONTHS = 24;
export const TEMPORAL_SHIFT_MONTHS = 18;

export type PatternEvidenceInput = {
  pattern: PatternTemplate;
  weight: number;
  observedAt: Date;
  isNegative: boolean;
  hadDigits: boolean;
};

export type PatternAggregate = {
  pattern: PatternTemplate;
  matchCount: number;
  sampleSize: number;
  recentMatchCount: number;
  recentSampleSize: number;
  confidence: number;
  recentConfidence: number;
  finalConfidence: number;
  allEvidenceOld: boolean;
  hasDigitsVariant: boolean;
  firstObservedAt: Date | null;
  lastObservedAt: Date | null;
};

export type ExclusionCounts = {
  genericMailbox: number;
  freeDomain: number;
  shortName: number;
  otherDomain: number;
  bounced: number;
  noPattern: number;
};

function monthsAgo(months: number, now = new Date()): Date {
  const d = new Date(now);
  d.setMonth(d.getMonth() - months);
  return d;
}

export function aggregatePatternEvidence(
  evidence: PatternEvidenceInput[],
  now = new Date(),
): PatternAggregate[] {
  const recentCutoff = monthsAgo(RECENT_EVIDENCE_MONTHS, now);
  const byPattern = new Map<PatternTemplate, PatternEvidenceInput[]>();

  for (const e of evidence) {
    const list = byPattern.get(e.pattern) ?? [];
    list.push(e);
    byPattern.set(e.pattern, list);
  }

  let totalPositiveWeight = 0;
  let totalRecentWeight = 0;
  for (const e of evidence) {
    if (e.isNegative) continue;
    totalPositiveWeight += e.weight;
    if (e.observedAt >= recentCutoff) totalRecentWeight += e.weight;
  }

  const aggregates: PatternAggregate[] = [];
  for (const [pattern, rows] of byPattern) {
    let matchCount = 0;
    let sampleSize = 0;
    let recentMatch = 0;
    let recentSample = 0;
    let hasDigits = false;
    let first: Date | null = null;
    let last: Date | null = null;
    let anyRecentPositive = false;

    for (const r of rows) {
      if (r.hadDigits) hasDigits = true;
      if (!r.isNegative && r.observedAt >= recentCutoff) anyRecentPositive = true;
      matchCount += r.weight;
      sampleSize += Math.abs(r.weight);
      if (r.observedAt >= recentCutoff) {
        recentMatch += r.weight;
        recentSample += Math.abs(r.weight);
      }
      if (!first || r.observedAt < first) first = r.observedAt;
      if (!last || r.observedAt > last) last = r.observedAt;
    }

    const confidence = bayesianConfidence(
      Math.max(0, matchCount),
      Math.max(1, totalPositiveWeight),
    );
    const recentConfidence = bayesianConfidence(
      Math.max(0, recentMatch),
      Math.max(1, totalRecentWeight || 1),
    );

    const allEvidenceOld =
      rows.filter((r) => !r.isNegative).length > 0 && !anyRecentPositive;

    let finalConfidence = recentSample >= 3 ? recentConfidence : confidence;
    if (allEvidenceOld && recentSample < 3) {
      finalConfidence = confidence * 0.8;
    }

    if (matchCount > 0 || sampleSize > 0) {
      aggregates.push({
        pattern,
        matchCount: Math.round(Math.max(0, matchCount)),
        sampleSize: Math.round(sampleSize),
        recentMatchCount: Math.round(Math.max(0, recentMatch)),
        recentSampleSize: Math.round(recentSample),
        confidence,
        recentConfidence,
        finalConfidence,
        allEvidenceOld,
        hasDigitsVariant: hasDigits,
        firstObservedAt: first,
        lastObservedAt: last,
      });
    }
  }

  return aggregates.sort((a, b) => b.finalConfidence - a.finalConfidence);
}

export function dominantPatternForWindow(
  evidence: PatternEvidenceInput[],
  after: Date,
  before?: Date,
): PatternTemplate | null {
  const tallies = new Map<PatternTemplate, number>();
  for (const e of evidence) {
    if (e.isNegative) continue;
    if (e.observedAt < after) continue;
    if (before && e.observedAt >= before) continue;
    tallies.set(e.pattern, (tallies.get(e.pattern) ?? 0) + e.weight);
  }
  let best: PatternTemplate | null = null;
  let bestW = -1;
  for (const [p, w] of tallies) {
    if (w > bestW) {
      bestW = w;
      best = p;
    }
  }
  return best;
}

export function assignPatternStatuses(input: {
  aggregates: PatternAggregate[];
  domainIsLegacy: boolean;
  evidence: PatternEvidenceInput[];
  now?: Date;
}): Map<PatternTemplate, { status: EmailPatternStatus; notes: string | null }> {
  const now = input.now ?? new Date();
  const newWindowStart = monthsAgo(TEMPORAL_SHIFT_MONTHS, now);
  const result = new Map<
    PatternTemplate,
    { status: EmailPatternStatus; notes: string | null }
  >();

  const sorted = [...input.aggregates].sort(
    (a, b) => b.finalConfidence - a.finalConfidence,
  );
  const top = sorted[0];
  const second = sorted[1];

  const recentCutoff = monthsAgo(RECENT_EVIDENCE_MONTHS, now);
  const recentWeight = (pattern: PatternTemplate) =>
    input.evidence
      .filter(
        (e) =>
          e.pattern === pattern && !e.isNegative && e.observedAt >= recentCutoff,
      )
      .reduce((s, e) => s + e.weight, 0);

  let conflicted = false;
  if (top && second) {
    const topRecent = recentWeight(top.pattern);
    const secondRecent = recentWeight(second.pattern);
    if (
      top.finalConfidence >= 0.3 &&
      second.finalConfidence >= 0.3 &&
      topRecent >= 5 &&
      secondRecent >= 5
    ) {
      conflicted = true;
    }
  }

  const oldDominant = dominantPatternForWindow(
    input.evidence,
    new Date(0),
    newWindowStart,
  );
  const newDominant = dominantPatternForWindow(
    input.evidence,
    newWindowStart,
  );

  for (const agg of input.aggregates) {
    let status: EmailPatternStatus = "WEAK";
    let notes: string | null = null;

    const hasRecentEvidence =
      agg.lastObservedAt != null && agg.lastObservedAt >= recentCutoff;

    if (conflicted && agg.finalConfidence >= 0.3 && agg.sampleSize >= 5) {
      status = "CONFLICTED";
      if (top && second) {
        notes = `${top.pattern} vs ${second.pattern} — verify department or time period`;
      }
    } else if (
      input.domainIsLegacy ||
      !hasRecentEvidence ||
      agg.allEvidenceOld
    ) {
      status = "STALE";
    } else if (agg.finalConfidence >= 0.6 && agg.sampleSize >= 3 && hasRecentEvidence) {
      status = "ACTIVE";
    } else if (agg.finalConfidence >= 0.3 || agg.sampleSize >= 1) {
      status = "WEAK";
    }

    if (
      oldDominant &&
      newDominant &&
      oldDominant !== newDominant &&
      agg.pattern === oldDominant
    ) {
      status = "STALE";
      notes = `${oldDominant} until ${newWindowStart.getFullYear()}, ${newDominant} since`;
    }
    if (
      newDominant &&
      agg.pattern === newDominant &&
      status !== "CONFLICTED" &&
      agg.sampleSize >= 3 &&
      agg.finalConfidence >= 0.6
    ) {
      status = "ACTIVE";
    }

    result.set(agg.pattern, { status, notes });
  }

  return result;
}

export function emptyExclusions(): ExclusionCounts {
  return {
    genericMailbox: 0,
    freeDomain: 0,
    shortName: 0,
    otherDomain: 0,
    bounced: 0,
    noPattern: 0,
  };
}