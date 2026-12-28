import { getAiSettings } from "@/modules/intelligence/ai-settings";
import { canRunAi, getAiBudgetSnapshot } from "./budget";
import { completeValidated, hashInput } from "./complete";
import { findCachedAiOutput, logAiCall } from "./log";
import { sanitiseForLlm } from "./minimise";
import { createLlmProvider } from "./providers";
import type { AiSettings } from "@/modules/intelligence/ai-settings";
import type { AiCallPurpose, LlmProvider } from "./types";
import type { ZodType } from "zod";

export type AiRuntime = {
  settings: AiSettings;
  provider: LlmProvider;
};

export async function getAiRuntime(): Promise<AiRuntime | null> {
  try {
    const settings = await getAiSettings();
    const budget = await getAiBudgetSnapshot(settings);
    if (!canRunAi(settings, budget)) return null;
    return { settings, provider: createLlmProvider(settings) };
  } catch {
    return null;
  }
}

export async function invokeAi<T>(input: {
  runtime: AiRuntime;
  purpose: AiCallPurpose;
  payload: unknown;
  schema: ZodType<T>;
  candidateIds?: string[];
}): Promise<{ data: T; cacheHit: boolean } | { error: string }> {
  const started = Date.now();
  try {
    const budget = await getAiBudgetSnapshot(input.runtime.settings);
    if (budget.exhausted) return { error: "AI unavailable" };

    const user = JSON.stringify(sanitiseForLlm(input.payload));
    const inputHash = hashInput(input.purpose, user);
    const cached = await findCachedAiOutput(input.purpose, inputHash);
    if (cached?.outputJson) {
      const parsed = input.schema.safeParse(cached.outputJson);
      if (parsed.success) {
        await logAiCall({
          purpose: input.purpose,
          provider: input.runtime.provider.name,
          model: input.runtime.settings.model,
          inputHash,
          settings: input.runtime.settings,
          outputJson: parsed.data,
          promptTokens: 0,
          completionTokens: 0,
          costUsd: 0,
          latencyMs: Date.now() - started,
          success: true,
          candidateIds: input.candidateIds,
          cacheHit: true,
        });
        return { data: parsed.data, cacheHit: true };
      }
    }

    const result = await completeValidated(input.runtime.provider, {
      purpose: input.purpose,
      payload: input.payload,
      schema: input.schema,
    });
    if (!result.ok) {
      await logAiCall({
        purpose: input.purpose,
        provider: input.runtime.provider.name,
        model: input.runtime.settings.model,
        inputHash,
        settings: input.runtime.settings,
        promptTokens: 0,
        completionTokens: 0,
        costUsd: 0,
        latencyMs: Date.now() - started,
        success: false,
        error: result.error,
        candidateIds: input.candidateIds,
      });
      return { error: result.error };
    }

    await logAiCall({
      purpose: input.purpose,
      provider: input.runtime.provider.name,
      model: input.runtime.settings.model,
      inputHash: result.inputHash,
      settings: input.runtime.settings,
      prompt: result.rawUser,
      system: result.system,
      outputJson: result.data,
      promptTokens: result.usage.promptTokens,
      completionTokens: result.usage.completionTokens,
      costUsd: result.usage.costUsd,
      latencyMs: Date.now() - started,
      success: true,
      candidateIds: input.candidateIds,
    });
    return { data: result.data, cacheHit: false };
  } catch {
    return { error: "AI unavailable" };
  }
}
