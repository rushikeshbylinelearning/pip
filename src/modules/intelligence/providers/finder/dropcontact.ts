import type { FinderProvider, FinderInput, FinderResult } from "./types";
import { HttpStatusError, withRetries } from "@/modules/intelligence/providers/verification/resilience";

export class DropcontactFinderProvider implements FinderProvider {
  readonly name = "dropcontact";
  readonly costPerFound = 1;
  readonly chargesOnlyWhenFound = true;

  constructor(private readonly apiKey: string) {}

  async health() {
    return { ok: Boolean(this.apiKey) };
  }

  async find(input: FinderInput): Promise<FinderResult> {
    const json = await withRetries(async () => {
      const res = await fetch(
        `https://api.dropcontact.com/v1/enrich/all?data=${encodeURIComponent("true")}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Access-Token": this.apiKey,
          },
          body: JSON.stringify({
            data: [
              {
                first_name: input.first,
                last_name: input.last,
                website: input.domain,
                company: input.company,
                linkedin: input.linkedinUrl,
              },
            ],
          }),
        },
      );
      if (!res.ok) throw new HttpStatusError(res.status, `Dropcontact ${res.status}`);
      return res.json() as Promise<{
        data?: Array<{ email?: Array<{ email?: string }> }>;
      }>;
    });
    const email = json.data?.[0]?.email?.[0]?.email ?? null;
    return { email, confidence: email ? 70 : null, sourceInfo: { dropcontact: true } };
  }
}
