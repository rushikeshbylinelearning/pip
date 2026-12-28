import { describe, expect, it } from "vitest";
import { scoreProspectPair, type ProspectDedupProfile } from "./dedup";
import { DEFAULT_DEDUP_WEIGHTS } from "./dedup-settings";
import { normalizeFullNameForDedup } from "./name-dedup";

const W = DEFAULT_DEDUP_WEIGHTS;

function p(over: Partial<ProspectDedupProfile> = {}): ProspectDedupProfile {
  return {
    normalizedFirst: "aaliya",
    normalizedLast: "rahiman",
    organizationId: "org-1",
    organizationName: "GEMS Education",
    linkedinUrls: [],
    emails: [],
    city: "dubai",
    country: "uae",
    title: "principal",
    ...over,
  };
}

describe("scoreProspectPair", () => {
  const cases: {
    name: string;
    a: ProspectDedupProfile;
    b: ProspectDedupProfile;
    min: number;
    max: number;
    band?: "strong" | "possible" | "ignore";
  }[] = [
    {
      name: "same linkedin",
      a: p({ linkedinUrls: ["linkedin.com/in/a"] }),
      b: p({ linkedinUrls: ["linkedin.com/in/a"] }),
      min: 50,
      max: 120,
      band: "strong",
    },
    {
      name: "same email",
      a: p({ emails: ["a@gems.com"] }),
      b: p({ emails: ["a@gems.com"] }),
      min: 35,
      max: 120,
    },
    {
      name: "Mohammed / Muhammad same org",
      a: p({
        normalizedFirst: "mohammed",
        normalizedLast: "alfarsi",
        organizationName: "GEMS",
        organizationId: "o1",
      }),
      b: p({
        normalizedFirst: "muhammad",
        normalizedLast: "alfarsi",
        organizationName: "GEMS Education",
        organizationId: "o1",
      }),
      min: 30,
      max: 80,
      band: "possible",
    },
    {
      name: "Dr honorific stripped",
      a: p({
        normalizedFirst: "dr",
        normalizedLast: "smith",
      }),
      b: p({ normalizedFirst: "john", normalizedLast: "smith" }),
      min: 0,
      max: 39,
      band: "ignore",
    },
    {
      name: "same name same org",
      a: p(),
      b: p({ emails: ["b@gems.com"] }),
      min: 30,
      max: 90,
    },
    {
      name: "similar name same org A Rahiman",
      a: p({ normalizedFirst: "a", normalizedLast: "rahiman" }),
      b: p({ normalizedFirst: "aaliya", normalizedLast: "rahiman" }),
      min: 20,
      max: 70,
    },
    {
      name: "same name same domain",
      a: p({ emails: ["x@gems.com"] }),
      b: p({ emails: ["y@gems.com"] }),
      min: 20,
      max: 90,
    },
    {
      name: "same name same location",
      a: p(),
      b: p({ city: "dubai", country: "uae", organizationId: "org-2" }),
      min: 15,
      max: 50,
    },
    {
      name: "same title",
      a: p({ title: "Head of School" }),
      b: p({ title: "head of school" }),
      min: 35,
      max: 70,
    },
    {
      name: "different linkedin same org penalty",
      a: p({
        linkedinUrls: ["linkedin.com/in/a"],
        organizationId: "o1",
      }),
      b: p({
        linkedinUrls: ["linkedin.com/in/b"],
        organizationId: "o1",
      }),
      min: -10,
      max: 40,
    },
    {
      name: "same name different companies ignore",
      a: p({ organizationId: "o1", organizationName: "Acme" }),
      b: p({
        organizationId: "o2",
        organizationName: "Globex",
        emails: ["a@acme.com"],
      }),
      min: -30,
      max: 39,
      band: "ignore",
    },
    {
      name: "unrelated names ignore",
      a: p({ normalizedFirst: "jane", normalizedLast: "doe" }),
      b: p({ normalizedFirst: "john", normalizedLast: "smith" }),
      min: 0,
      max: 0,
      band: "ignore",
    },
    {
      name: "linkedin + email strong",
      a: p({
        linkedinUrls: ["linkedin.com/in/x"],
        emails: ["e@gems.com"],
      }),
      b: p({
        linkedinUrls: ["linkedin.com/in/x"],
        emails: ["e@gems.com"],
      }),
      min: 85,
      max: 200,
      band: "strong",
    },
    {
      name: "GEMS vs GEMS Education similar org",
      a: p({ organizationName: "GEMS" }),
      b: p({ organizationName: "GEMS Education", organizationId: "org-1" }),
      min: 30,
      max: 50,
    },
    {
      name: "abdul vs abdel",
      a: p({
        normalizedFirst: "abdul",
        normalizedLast: "khan",
        organizationId: "o1",
      }),
      b: p({
        normalizedFirst: "abdel",
        normalizedLast: "khan",
        organizationId: "o1",
      }),
      min: 20,
      max: 70,
    },
    {
      name: "email only no name match",
      a: p({ normalizedFirst: "a", normalizedLast: "a" }),
      b: p({ normalizedFirst: "b", normalizedLast: "b", emails: ["z@gems.com"] }),
      min: 0,
      max: 35,
    },
    {
      name: "linkedin only different names",
      a: p({
        normalizedFirst: "a",
        normalizedLast: "one",
        linkedinUrls: ["linkedin.com/in/shared"],
      }),
      b: p({
        normalizedFirst: "b",
        normalizedLast: "two",
        linkedinUrls: ["linkedin.com/in/shared"],
      }),
      min: 50,
      max: 50,
    },
    {
      name: "different domain different org",
      a: p({
        organizationId: "o1",
        emails: ["a@acme.com"],
        organizationName: "Acme",
      }),
      b: p({
        organizationId: "o2",
        emails: ["b@globex.com"],
        organizationName: "Globex",
        normalizedFirst: "aaliya",
        normalizedLast: "rahiman",
      }),
      min: -25,
      max: 15,
    },
    {
      name: "name variant canonicalization",
      a: p({ normalizedFirst: "mohamed", normalizedLast: "ali" }),
      b: p({ normalizedFirst: "mohammed", normalizedLast: "ali" }),
      min: 0,
      max: 65,
    },
    {
      name: "free email domain no domain bonus",
      a: p({ emails: ["a@gmail.com"] }),
      b: p({ emails: ["b@gmail.com"] }),
      min: 30,
      max: 65,
    },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const r = scoreProspectPair(c.a, c.b, W);
      expect(r.score).toBeGreaterThanOrEqual(c.min);
      expect(r.score).toBeLessThanOrEqual(c.max);
      if (c.band) expect(r.band).toBe(c.band);
    });
  }

  it("GEMS fuzzy names normalize consistently", () => {
    const a = normalizeFullNameForDedup("mohammed", "al farsi");
    const b = normalizeFullNameForDedup("muhammad", "alfarsi");
    expect(a).toContain("mohammed");
    expect(b).toContain("mohammed");
  });
});