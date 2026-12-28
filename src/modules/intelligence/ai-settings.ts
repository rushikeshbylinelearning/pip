import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/secret-box";

export const AI_SETTING_KEY = "ai";

export const LLM_PROVIDER_IDS = ["anthropic", "openai", "openai_compatible"] as const;
export type LlmProviderId = (typeof LLM_PROVIDER_IDS)[number];

export type AiSettings = {
  enabled: boolean;
  useMockProvider: boolean;
  provider: LlmProviderId;
  model: string;
  apiKeyEncrypted: string;
  baseUrl: string;
  monthlyTokenBudget: number;
  monthlyCostBudgetUsd: number;
  requestTimeoutMs: number;
  storePromptsForDebug: boolean;
};

const DEFAULTS: AiSettings = {
  enabled: false,
  useMockProvider: process.env.NODE_ENV !== "production",
  provider: "anthropic",
  model: "claude-sonnet-4-5",
  apiKeyEncrypted: "",
  baseUrl: "",
  monthlyTokenBudget: 1_000_000,
  monthlyCostBudgetUsd: 20,
  requestTimeoutMs: 10_000,
  storePromptsForDebug: false,
};

export function parseAiSettings(value: unknown): AiSettings {
  const o = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const provider = LLM_PROVIDER_IDS.includes(o.provider as LlmProviderId)
    ? (o.provider as LlmProviderId)
    : DEFAULTS.provider;
  return {
    enabled: o.enabled === true,
    useMockProvider:
      typeof o.useMockProvider === "boolean" ? o.useMockProvider : DEFAULTS.useMockProvider,
    provider,
    model: typeof o.model === "string" && o.model.trim() ? o.model.trim() : DEFAULTS.model,
    apiKeyEncrypted: typeof o.apiKeyEncrypted === "string" ? o.apiKeyEncrypted : "",
    baseUrl: typeof o.baseUrl === "string" ? o.baseUrl : "",
    monthlyTokenBudget:
      typeof o.monthlyTokenBudget === "number" ? o.monthlyTokenBudget : DEFAULTS.monthlyTokenBudget,
    monthlyCostBudgetUsd:
      typeof o.monthlyCostBudgetUsd === "number"
        ? o.monthlyCostBudgetUsd
        : DEFAULTS.monthlyCostBudgetUsd,
    requestTimeoutMs:
      typeof o.requestTimeoutMs === "number" && o.requestTimeoutMs > 0
        ? o.requestTimeoutMs
        : DEFAULTS.requestTimeoutMs,
    storePromptsForDebug: o.storePromptsForDebug === true,
  };
}

export async function getAiSettings(): Promise<AiSettings> {
  const row = await prisma.setting.findUnique({ where: { key: AI_SETTING_KEY } });
  return parseAiSettings(row?.value);
}

export function toPublicAiSettings(settings: AiSettings) {
  const mask = maskSecret(settings.apiKeyEncrypted);
  return {
    enabled: settings.enabled,
    useMockProvider: settings.useMockProvider,
    provider: settings.provider,
    model: settings.model,
    baseUrl: settings.baseUrl,
    monthlyTokenBudget: settings.monthlyTokenBudget,
    monthlyCostBudgetUsd: settings.monthlyCostBudgetUsd,
    requestTimeoutMs: settings.requestTimeoutMs,
    storePromptsForDebug: settings.storePromptsForDebug,
    keyConfigured: mask.configured,
    keyHint: mask.hint,
  };
}

export type AiSettingsPatch = {
  enabled?: boolean;
  useMockProvider?: boolean;
  provider?: LlmProviderId;
  model?: string;
  apiKey?: string | null;
  clearKey?: boolean;
  baseUrl?: string;
  monthlyTokenBudget?: number;
  monthlyCostBudgetUsd?: number;
  requestTimeoutMs?: number;
  storePromptsForDebug?: boolean;
};

export async function saveAiSettings(patch: AiSettingsPatch): Promise<AiSettings> {
  const current = await getAiSettings();
  let apiKeyEncrypted = current.apiKeyEncrypted;
  if (patch.clearKey) apiKeyEncrypted = "";
  else if (typeof patch.apiKey === "string" && patch.apiKey.trim()) {
    apiKeyEncrypted = encryptSecret(patch.apiKey.trim());
  }
  const next: AiSettings = {
    enabled: patch.enabled ?? current.enabled,
    useMockProvider: patch.useMockProvider ?? current.useMockProvider,
    provider: patch.provider ?? current.provider,
    model: patch.model?.trim() || current.model,
    apiKeyEncrypted,
    baseUrl: patch.baseUrl ?? current.baseUrl,
    monthlyTokenBudget: patch.monthlyTokenBudget ?? current.monthlyTokenBudget,
    monthlyCostBudgetUsd: patch.monthlyCostBudgetUsd ?? current.monthlyCostBudgetUsd,
    requestTimeoutMs: patch.requestTimeoutMs ?? current.requestTimeoutMs,
    storePromptsForDebug: patch.storePromptsForDebug ?? current.storePromptsForDebug,
  };
  await prisma.setting.upsert({
    where: { key: AI_SETTING_KEY },
    create: { key: AI_SETTING_KEY, value: next },
    update: { value: next },
  });
  return next;
}

export function decryptAiKey(settings: AiSettings): string {
  if (!settings.apiKeyEncrypted) return "";
  return decryptSecret(settings.apiKeyEncrypted);
}
