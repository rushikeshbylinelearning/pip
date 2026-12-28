import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/secret-box";

export const ENRICHMENT_SETTING_KEY = "enrichment";

export const FINDER_IDS = ["hunter", "prospeo", "dropcontact"] as const;
export type FinderId = (typeof FINDER_IDS)[number];

export type FinderSetting = {
  enabled: boolean;
  apiKeyEncrypted: string;
};

export type EnrichmentSettings = {
  useMockProvider: boolean;
  providers: Record<FinderId, FinderSetting>;
  order: FinderId[];
  monthlyCreditBudget: number;
  dailyCap: number;
  perUserDailyCap: number;
  sendLinkedinUrl: boolean;
  verifyBeforeAccepting: boolean;
};

const DEFAULTS: EnrichmentSettings = {
  useMockProvider: process.env.NODE_ENV !== "production",
  providers: {
    hunter: { enabled: false, apiKeyEncrypted: "" },
    prospeo: { enabled: false, apiKeyEncrypted: "" },
    dropcontact: { enabled: false, apiKeyEncrypted: "" },
  },
  order: ["hunter", "prospeo", "dropcontact"],
  monthlyCreditBudget: 500,
  dailyCap: 100,
  perUserDailyCap: 30,
  sendLinkedinUrl: true,
  verifyBeforeAccepting: true,
};

function asProvider(raw: unknown): FinderSetting {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    enabled: o.enabled === true,
    apiKeyEncrypted: typeof o.apiKeyEncrypted === "string" ? o.apiKeyEncrypted : "",
  };
}

export function parseEnrichmentSettings(value: unknown): EnrichmentSettings {
  const o = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const providersRaw =
    o.providers && typeof o.providers === "object"
      ? (o.providers as Record<string, unknown>)
      : {};
  const order = Array.isArray(o.order)
    ? (o.order.filter((x) => FINDER_IDS.includes(x as FinderId)) as FinderId[])
    : [...DEFAULTS.order];
  return {
    useMockProvider:
      typeof o.useMockProvider === "boolean" ? o.useMockProvider : DEFAULTS.useMockProvider,
    providers: {
      hunter: asProvider(providersRaw.hunter),
      prospeo: asProvider(providersRaw.prospeo),
      dropcontact: asProvider(providersRaw.dropcontact),
    },
    order: order.length ? order : [...DEFAULTS.order],
    monthlyCreditBudget:
      typeof o.monthlyCreditBudget === "number"
        ? o.monthlyCreditBudget
        : DEFAULTS.monthlyCreditBudget,
    dailyCap: typeof o.dailyCap === "number" ? o.dailyCap : DEFAULTS.dailyCap,
    perUserDailyCap:
      typeof o.perUserDailyCap === "number" ? o.perUserDailyCap : DEFAULTS.perUserDailyCap,
    sendLinkedinUrl:
      typeof o.sendLinkedinUrl === "boolean" ? o.sendLinkedinUrl : DEFAULTS.sendLinkedinUrl,
    verifyBeforeAccepting:
      typeof o.verifyBeforeAccepting === "boolean"
        ? o.verifyBeforeAccepting
        : DEFAULTS.verifyBeforeAccepting,
  };
}

export async function getEnrichmentSettings(): Promise<EnrichmentSettings> {
  const row = await prisma.setting.findUnique({
    where: { key: ENRICHMENT_SETTING_KEY },
  });
  return parseEnrichmentSettings(row?.value);
}

export function toPublicEnrichmentSettings(settings: EnrichmentSettings) {
  return {
    useMockProvider: settings.useMockProvider,
    order: settings.order,
    monthlyCreditBudget: settings.monthlyCreditBudget,
    dailyCap: settings.dailyCap,
    perUserDailyCap: settings.perUserDailyCap,
    sendLinkedinUrl: settings.sendLinkedinUrl,
    verifyBeforeAccepting: settings.verifyBeforeAccepting,
    providers: FINDER_IDS.map((id) => {
      const p = settings.providers[id];
      const mask = maskSecret(p.apiKeyEncrypted);
      return { id, enabled: p.enabled, configured: mask.configured, hint: mask.hint };
    }),
  };
}

export type EnrichmentSettingsPatch = {
  useMockProvider?: boolean;
  order?: FinderId[];
  monthlyCreditBudget?: number;
  dailyCap?: number;
  perUserDailyCap?: number;
  sendLinkedinUrl?: boolean;
  verifyBeforeAccepting?: boolean;
  providers?: Partial<
    Record<FinderId, { enabled?: boolean; apiKey?: string | null; clearKey?: boolean }>
  >;
};

export async function saveEnrichmentSettings(
  patch: EnrichmentSettingsPatch,
): Promise<EnrichmentSettings> {
  const current = await getEnrichmentSettings();
  const next: EnrichmentSettings = {
    ...current,
    useMockProvider: patch.useMockProvider ?? current.useMockProvider,
    order: patch.order ?? current.order,
    monthlyCreditBudget: patch.monthlyCreditBudget ?? current.monthlyCreditBudget,
    dailyCap: patch.dailyCap ?? current.dailyCap,
    perUserDailyCap: patch.perUserDailyCap ?? current.perUserDailyCap,
    sendLinkedinUrl: patch.sendLinkedinUrl ?? current.sendLinkedinUrl,
    verifyBeforeAccepting: patch.verifyBeforeAccepting ?? current.verifyBeforeAccepting,
    providers: { ...current.providers },
  };
  if (patch.providers) {
    for (const id of FINDER_IDS) {
      const p = patch.providers[id];
      if (!p) continue;
      const cur = next.providers[id];
      let apiKeyEncrypted = cur.apiKeyEncrypted;
      if (p.clearKey) apiKeyEncrypted = "";
      else if (typeof p.apiKey === "string" && p.apiKey.trim()) {
        apiKeyEncrypted = encryptSecret(p.apiKey.trim());
      }
      next.providers[id] = { enabled: p.enabled ?? cur.enabled, apiKeyEncrypted };
    }
  }
  await prisma.setting.upsert({
    where: { key: ENRICHMENT_SETTING_KEY },
    create: { key: ENRICHMENT_SETTING_KEY, value: next },
    update: { value: next },
  });
  return next;
}

export function decryptFinderKey(settings: EnrichmentSettings, id: FinderId): string {
  const enc = settings.providers[id].apiKeyEncrypted;
  if (!enc) return "";
  return decryptSecret(enc);
}
