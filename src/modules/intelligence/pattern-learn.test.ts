import { describe, expect, it } from "vitest";
import {
  aggregatePatternEvidence,
  assignPatternStatuses,
  type PatternEvidenceInput,
} from "./pattern-learn";

const recent = new Date("2026-11-01");
const old = new Date("2021-06-01");

function ev(
  pattern: PatternEvidenceInput["pattern"],
  at: Date,
  weight = 1,
): PatternEvidenceInput {
  return { pattern, weight, observedAt: at, isNegative: false, hadDigits: false };
}

describe("aggregatePatternEvidence", () => {
  it("prefers recent confidence when recentSampleSize ≥ 3", () => {
    const evidence = [
      ...Array.from({ length: 10 }, () => ev("first.last", old)),
      ...Array.from({ length: 6 }, () => ev("flast", recent)),
    ];
    const rows = aggregatePatternEvidence(evidence, recent);
    const flast = rows.find((r) => r.pattern === "flast")!;
    const firstLast = rows.find((r) => r.pattern === "first.last")!;
    expect(flast.recentSampleSize).toBeGreaterThanOrEqual(3);
    expect(flast.finalConfidence).toBeGreaterThan(firstLast.finalConfidence);
  });
});

describe("assignPatternStatuses", () => {
  it("marks flast ACTIVE and first.last STALE after temporal shift", () => {
    const evidence = [
      ...Array.from({ length: 10 }, () => ev("first.last", old)),
      ...Array.from({ length: 6 }, () => ev("flast", recent)),
    ];
    const aggregates = aggregatePatternEvidence(evidence, recent);
    const statuses = assignPatternStatuses({
      aggregates,
      domainIsLegacy: false,
      evidence,
      now: recent,
    });
    expect(statuses.get("flast")?.status).toBe("ACTIVE");
    expect(statuses.get("first.last")?.status).toBe("STALE");
  });

  it("does not force a 1-sample pattern to ACTIVE", () => {
    const evidence = [ev("flast", recent)];
    const aggregates = aggregatePatternEvidence(evidence, recent);
    const statuses = assignPatternStatuses({
      aggregates,
      domainIsLegacy: false,
      evidence,
      now: recent,
    });
    expect(statuses.get("flast")?.status).toBe("WEAK");
  });

  it("detects CONFLICTED when top two patterns qualify", () => {
    const evidence = [
      ...Array.from({ length: 8 }, () => ev("first.last", recent)),
      ...Array.from({ length: 6 }, () => ev("flast", recent)),
    ];
    const aggregates = aggregatePatternEvidence(evidence, recent);
    const statuses = assignPatternStatuses({
      aggregates,
      domainIsLegacy: false,
      evidence,
      now: recent,
    });
    const conflicted = [...statuses.values()].filter(
      (s) => s.status === "CONFLICTED",
    );
    expect(conflicted.length).toBeGreaterThanOrEqual(1);
  });

  it("negative bounce evidence lowers pattern share", () => {
    const evidence: PatternEvidenceInput[] = [
      ...Array.from({ length: 5 }, () => ev("flast", recent)),
      {
        pattern: "flast",
        weight: -2,
        observedAt: recent,
        isNegative: true,
        hadDigits: false,
      },
    ];
    const without = aggregatePatternEvidence(
      evidence.filter((e) => !e.isNegative),
      recent,
    );
    const withNeg = aggregatePatternEvidence(evidence, recent);
    const a = without.find((r) => r.pattern === "flast")!.matchCount;
    const b = withNeg.find((r) => r.pattern === "flast")!.matchCount;
    expect(b).toBeLessThan(a);
  });
});