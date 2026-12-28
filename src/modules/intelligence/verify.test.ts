import { describe, expect, it } from "vitest";
import { verifyEmail } from "./verify";

describe("verifyEmail", () => {
  it("marks invalid syntax", async () => {
    const result = await verifyEmail("not-an-email");
    expect(result.status).toBe("INVALID");
    expect(result.stages.syntax.ok).toBe(false);
  });

  it("never maps local-only to VALID", async () => {
    const { mapLocalStatus } = await import("./verify");
    expect(
      mapLocalStatus({
        stages: {
          syntax: { ok: true },
          domainResolves: { ok: true },
          mx: { ok: true },
          disposable: { ok: true, flagged: false },
          webmail: { flagged: false },
          role: { flagged: false },
          gibberish: { flagged: false },
          catchAll: { flagged: false },
          unknown: { flagged: false },
        },
        candidateScore: 99,
      }),
    ).toBe("LIKELY");
  });

});