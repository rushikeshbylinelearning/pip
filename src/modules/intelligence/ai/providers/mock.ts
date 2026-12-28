import type { LlmCompleteInput, LlmProvider, LlmUsage } from "../types";

export type MockLlmOptions = {
  invalidThenValid?: boolean;
  alwaysInvalid?: boolean;
  timeoutMs?: number;
  capture?: LlmCompleteInput[];
  delayMs?: number;
};

export class MockLlmProvider implements LlmProvider {
  readonly name = "mock";
  private invalidCalls = 0;

  constructor(private readonly options: MockLlmOptions = {}) {}

  async complete(input: LlmCompleteInput): Promise<{ json: unknown; usage: LlmUsage }> {
    this.options.capture?.push(input);
    if (this.options.timeoutMs && this.options.timeoutMs > 0) {
      await new Promise((_, reject) => {
        setTimeout(() => reject(new Error("AI timeout")), this.options.timeoutMs);
      });
    }
    if (this.options.delayMs) {
      await new Promise((r) => setTimeout(r, this.options.delayMs));
    }
    if (this.options.alwaysInvalid) {
      return { json: { nope: true }, usage: zeroUsage() };
    }
    if (this.options.invalidThenValid && this.invalidCalls < 1) {
      this.invalidCalls += 1;
      return { json: "not-json-object", usage: zeroUsage() };
    }
    return { json: mockJsonFor(input), usage: zeroUsage() };
  }
}

function zeroUsage(): LlmUsage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 };
}

function mockJsonFor(input: LlmCompleteInput): unknown {
  const purpose = purposeFromSystem(input.system);
  const user = input.user;
  if (purpose === "NAME_INTERPRETATION") {
    const first = pick(user, "first") ?? "Abdul Rahman";
    const last = pick(user, "last") ?? "Al Hashimi";
    const firstCore = first.replace(/^(dr|mr|mrs|ms|prof|sheikh|eng)\.?\s+/i, "").trim();
    return {
      parts: {
        first: firstCore.split(/\s+/)[0] ?? firstCore,
        middle: firstCore.split(/\s+/).slice(1).join(" ") || null,
        last,
        particles: particlesIn(`${first} ${last}`),
      },
      variants: [
        { first: firstCore, last: last.replace(/^Al\s+/i, "Al"), reason: "Drop honorific, keep particle" },
        {
          first: firstCore.replace(/\s+/g, ""),
          last: last.replace(/\s+/g, ""),
          reason: "Compact transliteration",
        },
        {
          first: firstCore.split(/\s+/).slice(-1)[0] ?? firstCore,
          last: last.replace(/^(Al|El)\s+/i, ""),
          reason: "Given name + family without particle",
        },
      ],
      swapped: false,
      explanation: `Interpreted “${first} ${last}” into structured name parts and transliteration variants.`,
      confidence: 0.82,
    };
  }
  if (purpose === "CONFLICTING_EVIDENCE") {
    return {
      ranking: [
        { pattern: "first.last", score: 0.8, reason: "Most common when evidence is split" },
        { pattern: "flast", score: 0.55, reason: "Present but weaker" },
        { pattern: "f.last", score: 0.4, reason: "Occasional" },
      ],
      explanation: "Evidence is split; first.last is the safest ranking among observed patterns.",
      confidence: 0.7,
    };
  }
  if (purpose === "DOMAIN_RESOLUTION") {
    const domain = pick(user, "currentDomain") ?? "example.com";
    return {
      suggestedDomain: domain,
      reason: "Primary email domain has the most evidence for this title/location.",
      confidence: 0.6,
    };
  }
  return {
    explanation:
      "Candidate #1 matches the strongest observed pattern and a cleaner identity mapping than #2.",
  };
}

function purposeFromSystem(system: string): string {
  const m = system.match(/PURPOSE:\s*([A-Z_]+)/);
  return m?.[1] ?? "";
}

function pick(user: string, key: string): string | null {
  try {
    const parsed = JSON.parse(user) as Record<string, unknown>;
    const v = parsed[key];
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

function particlesIn(name: string): string[] {
  const found: string[] = [];
  for (const p of ["Al", "El", "Bin", "Abdul", "Van", "De", "Von", "Ibn"]) {
    if (new RegExp(`\\b${p}\\b`, "i").test(name)) found.push(p);
  }
  return found;
}
