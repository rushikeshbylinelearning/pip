import type { FinderProvider, FinderInput, FinderResult } from "./types";
import { HttpStatusError, withRetries } from "@/modules/intelligence/providers/verification/resilience";

export class ProspeoFinderProvider implements FinderProvider {
  readonly name = "prospeo";
  readonly costPerFound = 1;
  readonly chargesOnlyWhenFound = true;

  constructor(private readonly apiKey: string) {}

  async health() {
    return { ok: Boolean(this.apiKey), message: this.apiKey ? undefined : "No key" };
  }

  async find(input: FinderInput): Promise<FinderResult> {
    const json = await withRetries(async () => {
      const res = await fetch("https://api.prospeo.io/email-finder", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-KEY": this.apiKey },
        body: JSON.stringify({
          first_name: input.first,
          last_name: input.last,
          company: input.company,
          domain: input.domain,
        }),
      });
      if (!res.ok) throw new HttpStatusError(res.status, `Prospeo ${res.status}`);
      return res.json() as Promise<{
        error?: boolean;
        response?: { email?: { email?: string; confidence?: number } };
      }>;
    });
    const email = json.response?.email?.email ?? null;
    return {
      email,
      confidence: json.response?.email?.confidence ?? null,
      sourceInfo: { prospeo: true },
    };
  }
}
