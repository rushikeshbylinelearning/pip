import { describe, expect, it } from "vitest";
import { completeValidated } from "./complete";
import { MockLlmProvider } from "./providers/mock";
import { nameInterpretationSchema } from "./schemas";
import { assertMinimisedPayload, sanitiseForLlm } from "./minimise";
import { nameNeedsAi, detectAiTriggers, hasHonorific, hasParticle } from "./triggers";
import { applyAdjacentReorder, capAiSuggestedLabel } from "./reorder";

describe("completeValidated", () => {
  it("accepts valid JSON", async () => {
    const provider = new MockLlmProvider();
    const out = await completeValidated(provider, {
      purpose: "NAME_INTERPRETATION",
      schema: nameInterpretationSchema,
      payload: { first: "Abdul Rahman", last: "Al Hashimi" },
    });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.data.variants.length).toBeGreaterThan(0);
      expect(out.data.parts.particles.length).toBeGreaterThan(0);
    }
  });

  it("retries invalid JSON then succeeds", async () => {
    const provider = new MockLlmProvider({ invalidThenValid: true });
    const out = await completeValidated(provider, {
      purpose: "NAME_INTERPRETATION",
      schema: nameInterpretationSchema,
      payload: { first: "Ada", last: "Lovelace" },
    });
    expect(out.ok).toBe(true);
  });

  it("discards after invalid JSON retry", async () => {
    const provider = new MockLlmProvider({ alwaysInvalid: true });
    const out = await completeValidated(provider, {
      purpose: "NAME_INTERPRETATION",
      schema: nameInterpretationSchema,
      payload: { first: "Ada", last: "Lovelace" },
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toBe("AI unavailable");
  });

  it("timeout leaves deterministic path (unavailable)", async () => {
    const provider = new MockLlmProvider({ timeoutMs: 5 });
    const out = await completeValidated(provider, {
      purpose: "NAME_INTERPRETATION",
      schema: nameInterpretationSchema,
      payload: { first: "Ada", last: "Lovelace" },
    });
    expect(out.ok).toBe(false);
  });
});

describe("data minimisation", () => {
  it("flags notes, body, custom fields, phones", () => {
    const v = assertMinimisedPayload({
      first: "Ada",
      notes: "secret",
      customFields: { x: 1 },
      phone: "123",
    });
    expect(v.length).toBeGreaterThan(0);
  });

  it("strips forbidden keys from payload sent to the model", async () => {
    const capture: Parameters<MockLlmProvider["complete"]>[0][] = [];
    const provider = new MockLlmProvider({ capture });
    const cleaned = sanitiseForLlm({
      first: "Ada",
      last: "Lovelace",
      notes: "do not send",
      body: "conversation",
      customFields: { a: 1 },
    });
    await completeValidated(provider, {
      purpose: "NAME_INTERPRETATION",
      schema: nameInterpretationSchema,
      payload: cleaned,
    });
    expect(capture[0]?.user).not.toMatch(/do not send|conversation|"a":\s*1/);
    expect(JSON.parse(capture[0]!.user)).toEqual({ first: "Ada", last: "Lovelace" });
  });
});

describe("triggers", () => {
  it("flags Dr. Abdul Rahman Al Hashimi", () => {
    expect(hasHonorific("Dr. Abdul Rahman")).toBe(true);
    expect(hasParticle("Abdul Rahman Al Hashimi")).toBe(true);
    expect(nameNeedsAi("Dr. Abdul Rahman", "Al Hashimi")).toBe(true);
  });

  it("flags CONFLICTED domain evidence", () => {
    const t = detectAiTriggers({
      first: "Ada",
      last: "Lovelace",
      conflicted: true,
      patternStatuses: ["CONFLICTED"],
      currentDomains: [
        { domain: "a.com", type: "PRIMARY_EMAIL", isCurrent: true, emailCount: 2 },
      ],
    });
    expect(t).toContain("CONFLICTING_EVIDENCE");
  });
});

describe("reorder and label cap", () => {
  it("only swaps adjacent ranks", () => {
    const items = [{ email: "a" }, { email: "b" }, { email: "c" }];
    const out = applyAdjacentReorder(items, ["c", "b", "a"], (x) => x.email);
    expect(out.map((x) => x.email)).toEqual(["b", "c", "a"]);
  });

  it("caps AI_SUGGESTED at POSSIBLE unless verified", () => {
    const capped = capAiSuggestedLabel(
      {
        generationMethod: "AI_SUGGESTED",
        label: "LIKELY",
        plausibility: 88,
        verificationStatus: null,
      },
      40,
      70,
    );
    expect(capped.label).toBe("POSSIBLE");
    expect(capped.plausibility).toBeLessThan(70);
    const verified = capAiSuggestedLabel(
      {
        generationMethod: "AI_SUGGESTED",
        label: "LIKELY",
        plausibility: 88,
        verificationStatus: "VALID",
      },
      40,
      70,
    );
    expect(verified.label).toBe("LIKELY");
  });
});

describe("budget stop", () => {
  it("does not run when budget is exhausted", async () => {
    const { canRunAi } = await import("./budget");
    expect(canRunAi({ enabled: true }, { exhausted: true })).toBe(false);
    expect(canRunAi({ enabled: true }, { exhausted: false })).toBe(true);
    expect(canRunAi({ enabled: false }, { exhausted: false })).toBe(false);
  });
});

describe("cache key", () => {
  it("is stable for the same payload", async () => {
    const { hashInput } = await import("./complete");
    const a = hashInput("NAME_INTERPRETATION", '{"first":"Ada"}');
    const b = hashInput("NAME_INTERPRETATION", '{"first":"Ada"}');
    expect(a).toBe(b);
  });
});
