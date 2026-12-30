import { describe, expect, it } from "vitest";
import { buildNormalizedOrgRow } from "./normalize-org-row";
import {
  classifyEmailForOrg,
  domainFromEmailValue,
  parseDomainList,
  websiteDomain,
} from "./domain-values";

describe("org import domain values", () => {
  it("extracts domain from email", () => {
    expect(domainFromEmailValue("info@disdubai.ae").domain).toBe("disdubai.ae");
  });

  it("ignores webmail domains", () => {
    const r = domainFromEmailValue("jane@gmail.com");
    expect(r.domain).toBeNull();
    expect(r.personalWebmail).toBe(true);
  });

  it("parses website host", () => {
    expect(websiteDomain("https://www.disdubai.ae/about")).toBe("disdubai.ae");
  });

  it("stores email and website domains on normalized row", () => {
    const built = buildNormalizedOrgRow({
      "org.organization": "Deira International School",
      "org.email": "info@disdubai.ae",
      "org.website": "https://www.disdubai.ae",
    });
    const domains = built.normalized.domains.map((d) => d.domain);
    expect(domains).toContain("disdubai.ae");
    expect(built.normalized.genericEmails).toContain("info@disdubai.ae");
  });

  it("parses additional domain lists", () => {
    expect(parseDomainList("a.com, b.edu; c.org")).toEqual([
      "a.com",
      "b.edu",
      "c.org",
    ]);
  });

  it("detects role emails", () => {
    expect(classifyEmailForOrg("admissions@school.edu").kind).toBe("role");
  });

  it("keeps distinct email and website domains", () => {
    const built = buildNormalizedOrgRow({
      "org.organization": "Acme",
      "org.email": "info@mail.acme.com",
      "org.website": "https://www.acme.com",
    });
    const byKind = Object.fromEntries(
      built.normalized.domains.map((d) => [d.kind, d.domain]),
    );
    expect(byKind.email).toBe("mail.acme.com");
    expect(byKind.website).toBe("acme.com");
  });
});