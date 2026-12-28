import { prisma } from "@/lib/db";
import type { AiSettings } from "@/modules/intelligence/ai-settings";
import type { AiCallPurpose } from "./types";
import type { Prisma } from "@prisma/client";

const CACHE_MS = 30 * 24 * 60 * 60 * 1000;

export async function findCachedAiOutput(purpose: AiCallPurpose, inputHash: string) {
  const since = new Date(Date.now() - CACHE_MS);
  return prisma.aiCall.findFirst({
    where: {
      purpose,
      inputHash,
      success: true,
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function logAiCall(input: {
  purpose: AiCallPurpose;
  provider: string;
  model: string;
  inputHash: string;
  settings: AiSettings;
  prompt?: string;
  system?: string;
  outputJson?: unknown;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  latencyMs: number;
  success: boolean;
  error?: string;
  candidateIds?: string[];
  cacheHit?: boolean;
}) {
  const store = input.settings.storePromptsForDebug && !input.cacheHit;
  await prisma.aiCall.create({
    data: {
      purpose: input.purpose,
      provider: input.provider,
      model: input.model,
      inputHash: input.inputHash,
      promptDebug: store
        ? ({ system: input.system, user: input.prompt } as Prisma.InputJsonValue)
        : undefined,
      outputJson: (input.outputJson ?? undefined) as Prisma.InputJsonValue | undefined,
      promptTokens: input.promptTokens,
      completionTokens: input.completionTokens,
      tokenUsage: input.promptTokens + input.completionTokens,
      costUsd: input.costUsd,
      latencyMs: input.latencyMs,
      success: input.success,
      error: input.error,
      candidateIds: (input.candidateIds ?? []) as Prisma.InputJsonValue,
      cacheHit: input.cacheHit ?? false,
      promptExpiresAt: store ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) : null,
    },
  });
}

export async function purgeExpiredAiPrompts(): Promise<number> {
  const res = await prisma.aiCall.updateMany({
    where: {
      promptExpiresAt: { lte: new Date() },
    },
    data: { promptDebug: Prisma.DbNull, promptExpiresAt: null },
  });
  return res.count;
}
