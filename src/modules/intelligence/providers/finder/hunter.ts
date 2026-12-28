import type { FinderProvider, FinderInput, FinderResult } from "./types";
import { HttpStatusError, withRetries } from "@/modules/intelligence/providers/verification/resilience";

export class HunterFinderProvider implements FinderProvider {
  readonly name = "hunter";
  readonly costPerFound = 1;
  readonly chargesOnlyWhenFound = true;

  constructor(private readonly apiKey: string) {}

  async health() {
    const res = await fetch(
      `https://api.hunter.io/v2/account?api_key=${encodeURIComponent(this.apiKey)}`,
    );
    return { ok: res.ok, message: res.ok ? undefined : `HTTP ${res.status}` };
  }

  async find(input: FinderInput): Promise<FinderResult> {
    const params = new URLSearchParams({
      api_key: this.apiKey,
      first_name: input.first,
      last_name: input.last,
    });
    if (input.domain) params.set("domain", input.domain);
    else if (input.company) params.set("company", input.company);
    if (input.linkedinUrl) params.set("linkedin_handle", input.linkedinUrl);

    const json = await withRetries(async () => {
      const res = await fetch(`https://api.hunter.io/v2/email-finder?${params}`);
      if (!res.ok) throw new HttpStatusError(res.status, `Hunter finder ${res.status}`);
      return res.json() as Promise<{ data?: { email?: string; score?: number } }>;
    });
    const email = json.data?.email ?? null;
    return {
      email,
      confidence: typeof json.data?.score === "number" ? json.data.score : null,
      sourceInfo: { hunter: true },
    };
  }
}
