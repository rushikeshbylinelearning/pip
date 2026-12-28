import { describe, expect, it } from "vitest";
import {
  applyTakenCollision,
  computePlausibility,
  domainConfidenceScore,
  evidenceQualityScore,
  identityMatchScore,
  labelFromPlausibility,
  patternStrengthScore,
  suggestedLikelyThreshold,
  verificationResultScore,
} from "./scoring";

describe("patternStrengthScore", () => {
  it("halves STALE and caps CONFLICTED", () => {
    expect(patternStrengthScore({ recentConfidence: 0.8, status: "ACTIVE" })).toBe(0.8);
    expect(patternStrengthScore({ recentConfidence: 0.8, status: "STALE" })).toBe(0.4);
    expect(patternStrengthScore({ recentConfidence: 0.9, status: "CONFLICTED" })).toBe(0.5);
  });
});

describe("domainConfidenceScore", () => {
  it("rewards current primary MX domains", () => {
    const high = domainConfidenceScore({
      isCurrent: true,
      type: "PRIMARY_EMAIL",
      hasMx: true,
      hasEvidence: true,
    });
    const legacy = domainConfidenceScore({
      isCurrent: false,
      type: "LEGACY",
      hasMx: false,
      hasEvidence: false,
    });
    expect(high).toBeGreaterThan(legacy);
  });
});

describe("identityMatchScore", () => {
  it("lowers flast collisions at the same org", () => {
    const clean = identityMatchScore({
      first: "Ada",
      last: "Lovelace",
      localPart: "alovelace",
      hasMiddleName: false,
      nonLatin: false,
      sameOrgInitialLastCount: 1,
      pattern: "flast",
    });
    const collision = identityMatchScore({
      first: "Mary",
      last: "Taylor",
      localPart: "mtaylor",
      hasMiddleName: false,
      nonLatin: false,
      sameOrgInitialLastCount: 3,
      pattern: "flast",
    });
    expect(collision).toBeLessThan(clean);
  });
});

describe("evidenceQualityScore", () => {
  it("improves with sample size, recency, and confirmed share", () => {
    const weak = evidenceQualityScore({
      sampleSize: 2,
      recentSampleSize: 0,
      confirmedOrValidShare: 0,
    });
    const strong = evidenceQualityScore({
      sampleSize: 20,
      recentSampleSize: 20,
      confirmedOrValidShare: 1,
    });
    expect(strong).toBeGreaterThan(weak);
    expect(strong).toBe(1);
  });
});

describe("verificationResultScore", () => {
  it("maps statuses", () => {
    expect(verificationResultScore("VALID")).toBe(1);
    expect(verificationResultScore("CONFIRMED")).toBe(1);
    expect(verificationResultScore("ACCEPT_ALL")).toBe(0.5);
    expect(verificationResultScore("UNKNOWN")).toBe(0.4);
    expect(verificationResultScore(null)).toBeNull();
    expect(verificationResultScore("INVALID")).toBe(0);
  });
});

describe("computePlausibility", () => {
  it("ignores verificationResult and nulls", () => {
    const score = computePlausibility({
      patternStrength: 1,
      domainConfidence: 1,
      identityMatch: 1,
      evidenceQuality: 1,
      aiAssessment: null,
      verificationResult: 0,
    });
    expect(score).toBe(100);
  });

  it("includes AI only when present", () => {
    const without = computePlausibility({
      patternStrength: 0.5,
      domainConfidence: 0.5,
      identityMatch: 0.5,
      evidenceQuality: 0.5,
      aiAssessment: null,
      verificationResult: null,
    });
    const withAi = computePlausibility({
      patternStrength: 0.5,
      domainConfidence: 0.5,
      identityMatch: 0.5,
      evidenceQuality: 0.5,
      aiAssessment: 1,
      verificationResult: null,
    });
    expect(withAi).toBeGreaterThan(without);
  });
});

describe("labelFromPlausibility", () => {
  it("uses thresholds", () => {
    expect(labelFromPlausibility(70)).toBe("LIKELY");
    expect(labelFromPlausibility(40)).toBe("POSSIBLE");
    expect(labelFromPlausibility(10)).toBe("LOW");
    expect(labelFromPlausibility(72, 80, 40)).toBe("POSSIBLE");
  });
});

describe("applyTakenCollision", () => {
  it("drops the address to LOW", () => {
    const out = applyTakenCollision(88, 40);
    expect(out.label).toBe("LOW");
    expect(out.plausibility).toBeLessThan(40);
  });
});

describe("suggestedLikelyThreshold", () => {
  it("raises when hit rate is below 70%", () => {
    expect(suggestedLikelyThreshold(0.8, 70)).toBeNull();
    expect(suggestedLikelyThreshold(0.5, 70)).toBe(75);
  });
});
