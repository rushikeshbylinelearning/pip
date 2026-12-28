import { describe, expect, it } from "vitest";
import {
  providerBeatsLocal,
  resolveEmailStatus,
} from "./verification-types";
import { isWithinReverifyWindow, shouldRunProvider } from "./verification-policy";

describe("status precedence", () => {
  it("provider beats local", () => {
    expect(providerBeatsLocal("VALID", "LIKELY")).toBe("VALID");
    expect(providerBeatsLocal("INVALID", "LIKELY")).toBe("INVALID");
  });

  it("local never upgrades to VALID over a later provider UNKNOWN wait - provider last wins", () => {
    expect(
      resolveEmailStatus([
        { kind: "local", result: "LIKELY", createdAt: new Date(1) },
        { kind: "provider", result: "VALID", createdAt: new Date(2) },
      ]),
    ).toBe("VALID");
  });

  it("CONFIRMED from human beats later local", () => {
    expect(
      resolveEmailStatus([
        { kind: "provider", result: "VALID", createdAt: new Date(1) },
        { kind: "human", result: "CONFIRMED", createdAt: new Date(2) },
        { kind: "local", result: "LIKELY", createdAt: new Date(3) },
      ]),
    ).toBe("CONFIRMED");
  });

  it("newer INVALID from provider contradicts CONFIRMED", () => {
    expect(
      resolveEmailStatus([
        { kind: "human", result: "CONFIRMED", createdAt: new Date(1) },
        { kind: "provider", result: "INVALID", createdAt: new Date(2) },
      ]),
    ).toBe("INVALID");
  });

  it("BOUNCED from delivery holds unless VALID arrives", () => {
    expect(
      resolveEmailStatus([
        { kind: "delivery", result: "BOUNCED", createdAt: new Date(1) },
        { kind: "provider", result: "UNKNOWN", createdAt: new Date(2) },
      ]),
    ).toBe("BOUNCED");
    expect(
      resolveEmailStatus([
        { kind: "delivery", result: "BOUNCED", createdAt: new Date(1) },
        { kind: "provider", result: "VALID", createdAt: new Date(2) },
      ]),
    ).toBe("VALID");
  });
});

describe("verification policy", () => {
  it("skips provider for INVALID / DISPOSABLE / WEBMAIL", () => {
    expect(
      shouldRunProvider({
        trigger: "user",
        localStatus: "INVALID",
        lastProviderAt: null,
        reVerifyDays: 90,
        catchAllReuse: false,
      }).run,
    ).toBe(false);
    expect(
      shouldRunProvider({
        trigger: "bulk",
        localStatus: "DISPOSABLE",
        lastProviderAt: null,
        reVerifyDays: 90,
        catchAllReuse: false,
      }).run,
    ).toBe(false);
  });

  it("skips paid check on catch-all reuse unless forced", () => {
    expect(
      shouldRunProvider({
        trigger: "user",
        localStatus: "ACCEPT_ALL",
        lastProviderAt: null,
        reVerifyDays: 90,
        catchAllReuse: true,
      }),
    ).toEqual({ run: false, reason: "catch_all_reuse" });
    expect(
      shouldRunProvider({
        trigger: "user",
        localStatus: "ACCEPT_ALL",
        lastProviderAt: null,
        reVerifyDays: 90,
        catchAllReuse: true,
        force: true,
      }).run,
    ).toBe(true);
  });

  it("respects re-verify window", () => {
    const recent = new Date();
    expect(
      shouldRunProvider({
        trigger: "user",
        localStatus: "UNVERIFIED",
        lastProviderAt: recent,
        reVerifyDays: 90,
        catchAllReuse: false,
      }).run,
    ).toBe(false);
    expect(isWithinReverifyWindow(recent, 90)).toBe(true);
    expect(
      isWithinReverifyWindow(new Date(Date.now() - 91 * 24 * 60 * 60 * 1000), 90),
    ).toBe(false);
  });
});
