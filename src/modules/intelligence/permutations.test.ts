import { describe, expect, it } from "vitest";
import { normalizeStoredPattern } from "./email-pattern-library";
import { generateAllPermutations } from "./permutations";

describe("generateAllPermutations", () => {
  it("Rob Ousbey without middle → 34 unique addresses", () => {
    const rows = generateAllPermutations({
      first: "Rob",
      last: "Ousbey",
      domain: "distilled.net",
    });
    expect(rows.length).toBe(34);
    const emails = new Set(rows.map((r) => r.email));
    expect(emails.size).toBe(34);
    expect(emails.has("rob.ousbey@distilled.net")).toBe(true);
    expect(emails.has("rousbey@distilled.net")).toBe(true);
    expect(emails.has("ousbey.rob@distilled.net")).toBe(true);
    expect(emails.has("r-o@distilled.net")).toBe(true);
    expect(emails.has("rob_ousbey@distilled.net")).toBe(true);
    for (const e of emails) {
      const local = e.split("@")[0] ?? "";
      expect(local).not.toMatch(/\.\.|^\.|\.$|^\.|\.$|^_|_$|^-/);
      expect(local).not.toMatch(/--|__|\._|_\./);
      expect(e).not.toMatch(/@.*\{\}/);
    }
  });

  it("with middle name James → 46 addresses", () => {
    const rows = generateAllPermutations({
      first: "Rob",
      middle: "James",
      last: "Ousbey",
      domain: "distilled.net",
    });
    expect(rows.length).toBe(46);
    const emails = new Set(rows.map((r) => r.email));
    expect(emails.has("rjousbey@distilled.net")).toBe(true);
    expect(emails.has("rob.j.ousbey@distilled.net")).toBe(true);
    expect(emails.has("rob-james-ousbey@distilled.net")).toBe(true);
  });

  it("keeps the full hyphenated surname as well as joined and parts", () => {
    const rows = generateAllPermutations({
      first: "John",
      last: "Green-Otero",
      domain: "austinisd.org",
    });
    const emails = new Set(rows.map((r) => r.email));
    expect(emails.has("john.green-otero@austinisd.org")).toBe(true);
    expect(emails.has("john.greenotero@austinisd.org")).toBe(true);
    expect(emails.has("john.green@austinisd.org")).toBe(true);
    expect(emails.has("john.otero@austinisd.org")).toBe(true);
  });

  it("legacy keys map to templates", () => {
    expect(normalizeStoredPattern("first.last")).toBe("{fn}.{ln}");
    expect(normalizeStoredPattern("flast")).toBe("{fi}{ln}");
  });
});