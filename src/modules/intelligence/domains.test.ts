import { describe, expect, it } from "vitest";
import {
  classifyWebsiteOnlyDomain,
  detectMxProvider,
  isBlockedOrganizationDomain,
  isDomainRecent,
  parseWebsiteDomain,
  recomputePrimaryDomain,
  type DomainEmailStats,
  type DomainRowState,
} from "./domains";

describe("isBlockedOrganizationDomain", () => {
  it("rejects free email and linkedin", () => {
    expect(isBlockedOrganizationDomain("gmail.com")).toBe(true);
    expect(isBlockedOrganizationDomain("linkedin.com")).toBe(true);
    expect(isBlockedOrganizationDomain("bit.ly")).toBe(true);
  });

  it("allows corporate domains", () => {
    expect(isBlockedOrganizationDomain("abc.com")).toBe(false);
    expect(isBlockedOrganizationDomain("gemsedu.com")).toBe(false);
  });
});

describe("parseWebsiteDomain", () => {
  it("strips protocol and path", () => {
    expect(parseWebsiteDomain("https://www.Example.com/about")).toBe("example.com");
    expect(parseWebsiteDomain("http://gems.com")).toBe("gems.com");
  });
});

describe("detectMxProvider", () => {
  it("detects google and microsoft", () => {
    expect(detectMxProvider(["aspmx.l.google.com"])).toBe("GOOGLE");
    expect(detectMxProvider(["foo.mail.protection.outlook.com"])).toBe("MICROSOFT");
  });
});

describe("recomputePrimaryDomain", () => {
  const recent = new Date();
  const old = new Date("2020-01-01");

  function stats(
    entries: [string, number, Date | null][],
  ): Map<string, DomainEmailStats> {
    const m = new Map<string, DomainEmailStats>();
    for (const [domain, recentCount, lastSeen] of entries) {
      m.set(domain, {
        domain,
        emailCountRecent: recentCount,
        emailCountTotal: recentCount,
        lastSeenAt: lastSeen,
      });
    }
    return m;
  }

  it("prefers abc.com (recent) over abc.co.in (legacy)", () => {
    const domains: DomainRowState[] = [
      {
        domain: "abc.com",
        isPrimary: false,
        isCurrent: true,
        manualPrimary: false,
        type: "SECONDARY_EMAIL",
      },
      {
        domain: "abc.co.in",
        isPrimary: true,
        isCurrent: true,
        manualPrimary: false,
        type: "PRIMARY_EMAIL",
      },
    ];
    const { primaryDomain, legacyDomains } = recomputePrimaryDomain({
      domains,
      stats: stats([
        ["abc.com", 12, recent],
        ["abc.co.in", 2, old],
      ]),
      websiteDomain: "abc.com",
    });
    expect(primaryDomain).toBe("abc.com");
    expect(legacyDomains).toContain("abc.co.in");
  });

  it("respects manual primary override", () => {
    const domains: DomainRowState[] = [
      {
        domain: "abc.com",
        isPrimary: false,
        isCurrent: true,
        manualPrimary: false,
        type: "SECONDARY_EMAIL",
      },
      {
        domain: "abc.co.in",
        isPrimary: true,
        isCurrent: true,
        manualPrimary: true,
        type: "PRIMARY_EMAIL",
      },
    ];
    const { primaryDomain } = recomputePrimaryDomain({
      domains,
      stats: stats([
        ["abc.com", 50, recent],
        ["abc.co.in", 1, old],
      ]),
      websiteDomain: null,
    });
    expect(primaryDomain).toBe("abc.co.in");
  });

  it("ties broken by website match", () => {
    const domains: DomainRowState[] = [
      { domain: "a.com", isPrimary: false, isCurrent: true, manualPrimary: false, type: "UNKNOWN" },
      { domain: "b.com", isPrimary: false, isCurrent: true, manualPrimary: false, type: "UNKNOWN" },
    ];
    const { primaryDomain } = recomputePrimaryDomain({
      domains,
      stats: stats([
        ["a.com", 5, recent],
        ["b.com", 5, recent],
      ]),
      websiteDomain: "b.com",
    });
    expect(primaryDomain).toBe("b.com");
  });
});

describe("isDomainRecent", () => {
  it("uses 24-month window", () => {
    const now = new Date("2026-06-01T00:00:00Z");
    const ok = new Date("2025-01-01T00:00:00Z");
    const old = new Date("2020-01-01T00:00:00Z");
    expect(isDomainRecent(ok, now)).toBe(true);
    expect(isDomainRecent(old, now)).toBe(false);
  });
});

describe("classifyWebsiteOnlyDomain", () => {
  it("flags website-only when not in email set", () => {
    expect(classifyWebsiteOnlyDomain("careers.acme.com", ["acme.com"])).toBe(
      true,
    );
    expect(classifyWebsiteOnlyDomain("acme.com", ["acme.com"])).toBe(false);
  });
});