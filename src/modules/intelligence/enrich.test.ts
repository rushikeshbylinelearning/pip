import { describe, expect, it } from "vitest";
import { MockFinderProvider } from "./providers/finder/mock";
import { findWithFallback } from "./providers/finder";
import { nextEnrichStep } from "./enrich";

describe("waterfall stopping", () => {
  it("does not call later finders after a hit", async () => {
    let calls = 0;
    const first = new MockFinderProvider({ "ada|lovelace|school.edu": "ada@school.edu" });
    const second: MockFinderProvider = Object.assign(new MockFinderProvider(), {
      name: "second",
      async find() {
        calls += 1;
        return { email: "should-not@x.com", confidence: 1 };
      },
    });
    const out = await findWithFallback(
      { first: "Ada", last: "Lovelace", domain: "school.edu" },
      [first, second],
    );
    expect("result" in out && out.result.email).toBe("ada@school.edu");
    expect(calls).toBe(0);
  });

  it("stops cleanly when all finders miss", async () => {
    const empty = new MockFinderProvider({ "x|y|z.com": null });
    const out = await findWithFallback(
      { first: "x", last: "y", domain: "z.com" },
      [empty],
    );
    expect("error" in out || ("result" in out && !out.result.email)).toBe(true);
  });
});

describe("waterfall stopping rules", () => {
  it("free path never calls providers", () => {
    expect(
      nextEnrichStep({
        hasValidConfirmed: true,
        hasActiveLikely: false,
        remainingBudget: 10,
      }),
    ).toBe("existing");
    expect(
      nextEnrichStep({
        hasValidConfirmed: false,
        hasActiveLikely: true,
        remainingBudget: 10,
      }),
    ).toBe("pattern");
  });

  it("budget exhausted stops cleanly", () => {
    expect(
      nextEnrichStep({
        hasValidConfirmed: false,
        hasActiveLikely: false,
        remainingBudget: 0,
      }),
    ).toBe("budget");
  });

  it("skipFinders never reaches finder or budget", () => {
    expect(
      nextEnrichStep({
        hasValidConfirmed: false,
        hasActiveLikely: false,
        remainingBudget: 0,
        skipFinders: true,
      }),
    ).toBe("none");
  });
});

describe("rejected candidates are not re-proposed", () => {
  it("filters rejected emails from address lists", async () => {
    const { dedupeAddresses } = await import("./candidates");
    const list = dedupeAddresses([
      { email: "a@x.com", pattern: "first.last" },
      { email: "a@x.com", pattern: "flast" },
    ]);
    const rejected = new Set(["a@x.com"]);
    const filtered = list.filter((a) => !rejected.has(a.email));
    expect(filtered).toHaveLength(0);
  });
});
