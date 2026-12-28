import type { FinderProvider, FinderInput, FinderResult } from "./types";
import { generateLocalPart } from "@/modules/intelligence/patterns";

export class MockFinderProvider implements FinderProvider {
  readonly name = "mock";
  readonly costPerFound = 1;
  readonly chargesOnlyWhenFound = true;

  constructor(private readonly map: Record<string, string | null> = {}) {}

  async health() {
    return { ok: true, message: "Mock finder" };
  }

  async find(input: FinderInput): Promise<FinderResult> {
    const key = `${input.first}|${input.last}|${input.domain ?? ""}`.toLowerCase();
    if (key in this.map) {
      return { email: this.map[key] ?? null, confidence: this.map[key] ? 90 : null };
    }
    if (!input.domain) return { email: null, confidence: null };
    if (input.last.toLowerCase() === "unknown") {
      return { email: null, confidence: null };
    }
    const local = generateLocalPart("first.last", {
      first: input.first,
      last: input.last,
    });
    return {
      email: `${local}@${input.domain.toLowerCase()}`,
      confidence: 85,
      sourceInfo: { mock: true },
    };
  }
}
