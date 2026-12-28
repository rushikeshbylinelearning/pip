import { createHash } from "node:crypto";
import type { ZodType } from "zod";
import { assertMinimisedPayload, sanitiseForLlm } from "./minimise";
import type { AiCallPurpose, LlmProvider, LlmUsage } from "./types";
import { jsonSchemaForPurpose } from "./schemas";

export type CompleteOk<T> = {
  ok: true;
  data: T;
  usage: LlmUsage;
  inputHash: string;
  cacheHit: boolean;
  rawUser: string;
  system: string;
};

export type CompleteErr = { ok: false; error: string };

export async function completeValidated<T>(
  provider: LlmProvider,
  input: {
    purpose: AiCallPurpose;
    payload: unknown;
    schema: ZodType<T>;
    systemExtra?: string;
    maxTokens?: number;
  },
): Promise<CompleteOk<T> | CompleteErr> {
  const payload = sanitiseForLlm(input.payload);
  const violations = assertMinimisedPayload(payload);
  if (violations.length) {
    return { ok: false, error: "AI unavailable" };
  }
  const user = JSON.stringify(payload);
  const system = [
    `PURPOSE: ${input.purpose}`,
    "You assist an email-pattern engine. Return JSON only matching the schema.",
    "Do not invent verification status. Do not include emails of other people.",
    input.systemExtra ?? "",
  ]
    .filter(Boolean)
    .join("\n");
  const inputHash = hashInput(input.purpose, user);
  const jsonSchema = jsonSchemaForPurpose(input.purpose);
  const maxTokens = input.maxTokens ?? 600;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await provider.complete({
        system,
        user,
        jsonSchema,
        maxTokens,
      });
      const parsed = input.schema.safeParse(result.json);
      if (parsed.success) {
        return {
          ok: true,
          data: parsed.data,
          usage: result.usage,
          inputHash,
          cacheHit: false,
          rawUser: user,
          system,
        };
      }
    } catch {
      if (attempt === 1) {
        return { ok: false, error: "AI unavailable" };
      }
    }
  }
  return { ok: false, error: "AI unavailable" };
}

export function hashInput(purpose: string, userJson: string): string {
  return createHash("sha256").update(`${purpose}\n${userJson}`).digest("hex");
}
