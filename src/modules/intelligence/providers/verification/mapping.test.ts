import { describe, expect, it } from "vitest";
import { mapHunterStatus } from "./hunter";
import { mapZeroBounceStatus } from "./zerobounce";
import { mapNeverBounceStatus } from "./neverbounce";
import { MockProvider } from "./mock";
import { CircuitBreaker } from "./resilience";
import { verifyWithFallback } from "./index";
import type { VerificationProvider } from "./types";
import type { NormalizedVerificationResult } from "@/modules/intelligence/verification-types";

describe("Hunter mapping", () => {
  it("maps valid / invalid / accept_all / webmail / disposable / unknown", () => {
    expect(mapHunterStatus({ status: "valid", score: 90 }).status).toBe("VALID");
    expect(mapHunterStatus({ status: "invalid" }).status).toBe("INVALID");
    expect(mapHunterStatus({ status: "accept_all", accept_all: true }).status).toBe(
      "ACCEPT_ALL",
    );
    expect(mapHunterStatus({ status: "webmail", webmail: true }).status).toBe("WEBMAIL");
    expect(mapHunterStatus({ status: "disposable", disposable: true }).status).toBe(
      "DISPOSABLE",
    );
    expect(mapHunterStatus({ status: "unknown" }).status).toBe("UNKNOWN");
  });
});

describe("ZeroBounce mapping", () => {
  it("maps fixture statuses", () => {
    expect(mapZeroBounceStatus({ status: "valid" }).status).toBe("VALID");
    expect(mapZeroBounceStatus({ status: "invalid" }).status).toBe("INVALID");
    expect(mapZeroBounceStatus({ status: "catch-all" }).status).toBe("ACCEPT_ALL");
    expect(mapZeroBounceStatus({ status: "unknown" }).status).toBe("UNKNOWN");
    expect(
      mapZeroBounceStatus({ status: "do_not_mail", sub_status: "disposable" }).status,
    ).toBe("DISPOSABLE");
  });
});

describe("NeverBounce mapping", () => {
  it("maps fixture statuses", () => {
    expect(mapNeverBounceStatus({ result: "valid" }).status).toBe("VALID");
    expect(mapNeverBounceStatus({ result: "invalid" }).status).toBe("INVALID");
    expect(mapNeverBounceStatus({ result: "disposable" }).status).toBe("DISPOSABLE");
    expect(mapNeverBounceStatus({ result: "catchall" }).status).toBe("ACCEPT_ALL");
    expect(mapNeverBounceStatus({ result: "unknown" }).status).toBe("UNKNOWN");
  });
});

describe("MockProvider", () => {
  it("returns VALID, INVALID, ACCEPT_ALL by address", async () => {
    const mock = new MockProvider();
    expect((await mock.verify("ada@school.edu")).status).toBe("VALID");
    expect((await mock.verify("fake@school.edu")).status).toBe("INVALID");
    expect((await mock.verify("x@catchall.test")).status).toBe("ACCEPT_ALL");
  });
});

describe("circuit breaker fallback", () => {
  it("skips an open provider and uses the next", async () => {
    const breaker = new CircuitBreaker(1, 60_000);
    const failing: VerificationProvider = {
      name: "primary",
      costPerCheck: 1,
      async health() {
        return { ok: false };
      },
      async verify() {
        throw new Error("down");
      },
    };
    const fallback: VerificationProvider = {
      name: "fallback",
      costPerCheck: 1,
      async health() {
        return { ok: true };
      },
      async verify(): Promise<NormalizedVerificationResult> {
        return {
          status: "VALID",
          subChecks: {},
          score: 99,
          raw: {},
          costCredits: 1,
        };
      },
    };
    breaker.recordFailure("primary");
    const out = await verifyWithFallback("a@b.com", [failing, fallback], { breaker });
    expect("result" in out && out.result.status).toBe("VALID");
    if ("providerName" in out) expect(out.providerName).toBe("fallback");
  });
});
