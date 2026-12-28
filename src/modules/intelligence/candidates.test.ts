import { describe, expect, it } from "vitest";
import {
  computeEvidenceScore,
  computeFinalScore,
  dedupeAddresses,
  labelFromScore,
} from "./candidates";

describe("labelFromScore", () => {
  it("maps plausibility bands", () => {
    expect(labelFromScore(80)).toBe("LIKELY");
    expect(labelFromScore(70)).toBe("LIKELY");
    expect(labelFromScore(55)).toBe("POSSIBLE");
    expect(labelFromScore(40)).toBe("POSSIBLE");
    expect(labelFromScore(20)).toBe("LOW");
  });
});

describe("computeFinalScore", () => {
  it("weights pattern, evidence, and domain", () => {
    const score = computeFinalScore({
      patternScore: 1,
      evidenceScore: 1,
      domainScore: 1,
    });
    expect(score).toBe(100);
  });

  it("uses org confidence in formula", () => {
    const score = computeFinalScore({
      patternScore: 0.8,
      evidenceScore: 0.5,
      domainScore: 0.3,
    });
    const wsum = 0.4 + 0.15 + 0.25;
    expect(score).toBe(
      Math.round(100 * ((0.4 * 0.8 + 0.15 * 0.3 + 0.25 * 0.5) / wsum)),
    );
  });
});

describe("computeEvidenceScore", () => {
  it("caps at 1", () => {
    expect(computeEvidenceScore(5)).toBe(0.25);
    expect(computeEvidenceScore(20)).toBe(1);
    expect(computeEvidenceScore(100)).toBe(1);
  });
});

describe("dedupeAddresses", () => {
  it("dedupes by normalized email", () => {
    const list = dedupeAddresses([
      { email: "John.Doe@Acme.com", pattern: "first.last" },
      { email: "john.doe@acme.com", pattern: "firstlast" },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]!.email).toBe("john.doe@acme.com");
  });
});