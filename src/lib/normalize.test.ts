import { describe, expect, it } from "vitest";
import {
  extractDomain,
  normalizeEmail,
  normalizeLinkedin,
  normalizeName,
  normalizeOrgName,
} from "./normalize";

describe("normalizeName", () => {
  it("trims, lowercases, and collapses spaces", () => {
    expect(normalizeName("  John   Doe  ")).toBe("john doe");
  });

  it("strips diacritics and keeps hyphens", () => {
    expect(normalizeName("François Müller")).toBe("francois muller");
    expect(normalizeName("Mary-Jane")).toBe("mary-jane");
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  User@Example.COM ")).toBe("user@example.com");
  });
});

describe("extractDomain", () => {
  it("returns domain from email", () => {
    expect(extractDomain("jane@Acme.IO")).toBe("acme.io");
  });

  it("returns null for invalid email", () => {
    expect(extractDomain("not-an-email")).toBeNull();
    expect(extractDomain("@nodomain.com")).toBeNull();
  });
});

describe("normalizeLinkedin", () => {
  it("normalizes URLs to linkedin.com/in/slug", () => {
    expect(
      normalizeLinkedin("https://www.linkedin.com/in/jane-doe/?utm=1"),
    ).toBe("linkedin.com/in/jane-doe");
    expect(normalizeLinkedin("HTTP://LinkedIn.com/in/John_Doe/")).toBe(
      "linkedin.com/in/john_doe",
    );
  });

  it("returns null for invalid linkedin paths", () => {
    expect(normalizeLinkedin("https://linkedin.com/company/acme")).toBeNull();
    expect(normalizeLinkedin("")).toBeNull();
  });
});

describe("normalizeOrgName", () => {
  it("strips legal suffixes and punctuation", () => {
    expect(normalizeOrgName("Acme, Inc.")).toBe("acme");
    expect(normalizeOrgName("Globex LLC")).toBe("globex");
    expect(normalizeOrgName("Initech Corporation")).toBe("initech");
  });

  it("handles GEMS, Intl, FZ-LLC and and/the", () => {
    expect(normalizeOrgName("GEMS Winchester School")).toBe("gems winchester");
    expect(normalizeOrgName("Gems Winchester School Dubai")).toBe(
      "gems winchester dubai",
    );
    expect(normalizeOrgName("Acme International Ltd")).toBe("acme intl");
    expect(normalizeOrgName("Foo FZ-LLC")).toBe("foo");
    expect(normalizeOrgName("The Beta & Gamma Group")).toBe("beta and gamma");
  });
});