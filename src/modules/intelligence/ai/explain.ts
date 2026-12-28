import { getAiRuntime, invokeAi } from "./client";
import { explainSchema } from "./schemas";

export async function explainCandidates(input: {
  first: string;
  last: string;
  organizationName?: string | null;
  domain: string;
  top: { email: string; pattern: string; plausibility: number; whyText: string };
  second?: { email: string; pattern: string; plausibility: number; whyText: string };
}): Promise<{ explanation: string; ai: boolean }> {
  const fallback = input.second
    ? `${input.top.email} ranks above ${input.second.email} because it scores ${input.top.plausibility} vs ${input.second.plausibility} (${input.top.whyText}).`
    : `${input.top.email} is the top candidate (${input.top.whyText}).`;
  try {
    const runtime = await getAiRuntime();
    if (!runtime) return { explanation: fallback, ai: false };
    const out = await invokeAi({
      runtime,
      purpose: "EXPLAIN",
      schema: explainSchema,
      payload: {
        first: input.first,
        last: input.last,
        organizationName: input.organizationName ?? null,
        domain: input.domain,
        top: {
          pattern: input.top.pattern,
          plausibility: input.top.plausibility,
          why: input.top.whyText,
        },
        second: input.second
          ? {
              pattern: input.second.pattern,
              plausibility: input.second.plausibility,
              why: input.second.whyText,
            }
          : null,
      },
    });
    if ("data" in out) return { explanation: out.data.explanation, ai: true };
    return { explanation: fallback, ai: false };
  } catch {
    return { explanation: fallback, ai: false };
  }
}
