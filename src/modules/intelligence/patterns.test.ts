import { describe, expect, it } from "vitest";
import {
  bayesianConfidence,
  buildNameVariants,
  compactLocalFragment,
  detectPattern,
  generateLocalPart,
  parseEmailLocalPart,
  tallyPatternsFromSamples,
} from "./patterns";
import { ProspectEmailSource, ProspectEmailStatus } from "@prisma/client";

describe("compactLocalFragment", () => {
  it("strips diacritics and punctuation", () => {
    expect(compactLocalFragment("José")).toBe("jose");
    expect(compactLocalFragment("O'Brien")).toBe("obrien");
    expect(compactLocalFragment("Mary-Jane")).toBe("maryjane");
  });
});

describe("buildNameVariants", () => {
  it("keeps hyphens on last variant", () => {
    const v = buildNameVariants("Mary", "Smith-Jones");
    expect(v.last).toBe("smithjones");
    expect(v.lastHyphen).toBe("smith-jones");
  });
});

describe("parseEmailLocalPart", () => {
  it("strips plus tags before digit stripping", () => {
    const p = parseEmailLocalPart("john.doe+newsletter42@acme.com");
    expect(p?.digitsStripped).toBe("john.doe");
    expect(p?.hadTrailingDigits).toBe(false);
    expect(p?.plusTag).toBe("+newsletter42");
  });

  it("records digits only at end", () => {
    const p = parseEmailLocalPart("jane.smith2@acme.com");
    expect(p?.digitsStripped).toBe("jane.smith");
    expect(p?.hadTrailingDigits).toBe(true);
  });
});

describe("generateLocalPart", () => {
  const names = { first: "John", last: "Doe" };

  it.each([
    ["first.last", "john.doe"],
    ["firstlast", "johndoe"],
    ["flast", "jdoe"],
    ["f.last", "j.doe"],
    ["first_last", "john_doe"],
    ["first-last", "john-doe"],
    ["first", "john"],
    ["last", "doe"],
    ["firstl", "johnd"],
    ["first.l", "john.d"],
    ["lastfirst", "doejohn"],
    ["last.first", "doe.john"],
    ["lastf", "doej"],
    ["last.f", "doe.j"],
    ["fl", "jd"],
  ] as const)("pattern %s → %s", (pattern, expected) => {
    expect(generateLocalPart(pattern, names)).toBe(expected);
  });

  it("uses hyphenated last when requested", () => {
    expect(
      generateLocalPart(
        "first.last",
        { first: "Amy", last: "Smith-Jones" },
        { useHyphenatedLast: true },
      ),
    ).toBe("amy.smith-jones");
  });
});

describe("detectPattern", () => {
  it("detects first.last for typical corporate email", () => {
    const r = detectPattern("john.doe", "John", "Doe");
    expect(r.patterns?.[0]).toBe("first.last");
    expect(r.hadTrailingDigits).toBe(false);
  });

  it("detects flast", () => {
    expect(detectPattern("jdoe", "John", "Doe").patterns?.[0]).toBe("flast");
  });

  it("handles plus tags and digits via local part normalization", () => {
    const raw = parseEmailLocalPart("jane.smith+tag99@x.com")!;
    const r = detectPattern(raw.digitsStripped, "Jane", "Smith");
    expect(r.patterns?.[0]).toBe("first.last");
    expect(r.hadTrailingDigits).toBe(false);
  });

  it("matches hyphenated last emails", () => {
    const r = detectPattern("mary.smith-jones", "Mary", "Smith-Jones");
    expect(r.patterns?.[0]).toBe("first.last");
  });

  it("detects D'Souza last name", () => {
    const r = detectPattern("maria.dsouza", "Maria", "D'Souza");
    expect(r.patterns?.[0]).toBe("first.last");
  });

  it("detects José García", () => {
    const r = detectPattern("jose.garcia", "José", "García");
    expect(r.patterns?.[0]).toBe("first.last");
  });

  it("uses legal first/last when middle name is not in fields", () => {
    const r = detectPattern("robert.miller", "Robert", "Miller");
    expect(r.patterns?.[0]).toBe("first.last");
  });

  it("handles hyphenated first name compacted in local part", () => {
    expect(
      detectPattern("maryjane.smith", "Mary-Jane", "Smith").patterns?.[0],
    ).toBe("first.last");
  });

  it("detects first-only mailbox", () => {
    expect(detectPattern("john", "John", "Doe").patterns?.[0]).toBe("first");
  });

  it("returns null for unrelated local parts", () => {
    expect(detectPattern("random.user", "John", "Doe").patterns).toBeNull();
  });

  it("detects firstlast", () => {
    expect(detectPattern("johndoe", "John", "Doe").patterns?.[0]).toBe(
      "firstlast",
    );
  });

  it("detects first_last", () => {
    expect(detectPattern("john_doe", "John", "Doe").patterns?.[0]).toBe(
      "first_last",
    );
  });

  it("detects first-last", () => {
    expect(detectPattern("john-doe", "John", "Doe").patterns?.[0]).toBe(
      "first-last",
    );
  });

  it("detects f.last", () => {
    expect(detectPattern("j.doe", "John", "Doe").patterns?.[0]).toBe("f.last");
  });

  it("detects firstl", () => {
    expect(detectPattern("johnd", "John", "Doe").patterns?.[0]).toBe("firstl");
  });

  it("detects lastfirst", () => {
    expect(detectPattern("doejohn", "John", "Doe").patterns?.[0]).toBe(
      "lastfirst",
    );
  });

  it("detects fl", () => {
    expect(detectPattern("jd", "John", "Doe").patterns?.[0]).toBe("fl");
  });

  it("ignores plus tag in detectPattern input when passed stripped", () => {
    const r = detectPattern("alex.jones", "Alex", "Jones");
    expect(r.plusTag).toBeNull();
    expect(r.patterns?.[0]).toBe("first.last");
  });
});

describe("bayesianConfidence", () => {
  it("smooths toward prior", () => {
    expect(bayesianConfidence(0, 0)).toBeCloseTo(1 / 3);
    expect(bayesianConfidence(7, 10)).toBeCloseTo(8 / 13);
  });
});

describe("tallyPatternsFromSamples", () => {
  const base = {
    source: ProspectEmailSource.IMPORTED,
    status: ProspectEmailStatus.UNVERIFIED,
  };

  it("excludes short names and wrong domains", () => {
    const { sampleSize } = tallyPatternsFromSamples(
      [
        {
          emailId: "1",
          email: "a.b@other.com",
          firstName: "A",
          lastName: "Bee",
          ...base,
        },
        {
          emailId: "2",
          email: "john.doe@acme.com",
          firstName: "J",
          lastName: "Doe",
          ...base,
        },
      ],
      "acme.com",
    );
    expect(sampleSize).toBe(0);
  });

  it("weights CONFIRMED and VALID", () => {
    const { rows, sampleSize } = tallyPatternsFromSamples(
      [
        {
          emailId: "1",
          email: "john.doe@acme.com",
          firstName: "John",
          lastName: "Doe",
          source: ProspectEmailSource.CONFIRMED,
          status: ProspectEmailStatus.CONFIRMED,
        },
        {
          emailId: "2",
          email: "jane.smith@acme.com",
          firstName: "Jane",
          lastName: "Smith",
          ...base,
        },
      ],
      "acme.com",
    );
    expect(sampleSize).toBe(4);
    const firstLast = rows.find((r) => r.pattern === "first.last");
    expect(firstLast?.matchCount).toBe(4);
  });
});