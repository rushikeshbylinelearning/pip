import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/secret-box";

export const VERIFICATION_SETTING_KEY = "verification";

export const PROVIDER_IDS = ["hunter", "zerobounce", "neverbounce"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export type ProviderSetting = {
  enabled: boolean;
  apiKeyEncrypted: string;
};

export type VerificationSettings = {
  useMockProvider: boolean;
  providers: Record<ProviderId, ProviderSetting>;
  order: ProviderId[];
  monthlyCreditBudget: number;
  dailyCap: number;
  perUserDailyCap: number;
  reVerifyDays: number;
  verifyBeforeOutreach: boolean;
};

const DEFAULTS: VerificationSettings = {
  useMockProvider: process.env.NODE_ENV !== "production",
  providers: {
    hunter: { enabled: false, apiKeyEncrypted: "" },
    zerobounce: { enabled: false, apiKeyEncrypted: "" },
    neverbounce: { enabled: false, apiKeyEncrypted: "" },
  },
  order: ["hunter", "zerobounce", "neverbounce"],
  monthlyCreditBudget: 1000,
  dailyCap: 200,
  perUserDailyCap: 50,
  reVerifyDays: 90,
  verifyBeforeOutreach: true,
};

function asProvider(raw: unknown): ProviderSetting {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    enabled: o.enabled === true,
    apiKeyEncrypted: typeof o.apiKeyEncrypted === "string" ? o.apiKeyEncrypted : "",
  };
}

export function parseVerificationSettings(value: unknown): VerificationSettings {
  const o = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const providersRaw =
    o.providers && typeof o.providers === "object"
      ? (o.providers as Record<string, unknown>)
      : {};
  const order = Array.isArray(o.order)
    ? (o.order.filter((x) =>
        PROVIDER_IDS.includes(x as ProviderId),
      ) as ProviderId[])
    : [...DEFAULTS.order];
  return {
    useMockProvider:
      typeof o.useMockProvider === "boolean"
        ? o.useMockProvider
        : DEFAULTS.useMockProvider,
    providers: {
      hunter: asProvider(providersRaw.hunter),
      zerobounce: asProvider(providersRaw.zerobounce),
      neverbounce: asProvider(providersRaw.neverbounce),
    },
    order: order.length ? order : [...DEFAULTS.order],
    monthlyCreditBudget:
      typeof o.monthlyCreditBudget === "number"
        ? o.monthlyCreditBudget
        : DEFAULTS.monthlyCreditBudget,
    dailyCap: typeof o.dailyCap === "number" ? o.dailyCap : DEFAULTS.dailyCap,
    perUserDailyCap:
      typeof o.perUserDailyCap === "number"
        ? o.perUserDailyCap
        : DEFAULTS.perUserDailyCap,
    reVerifyDays:
      typeof o.reVerifyDays === "number" ? o.reVerifyDays : DEFAULTS.reVerifyDays,
    verifyBeforeOutreach:
      typeof o.verifyBeforeOutreach === "boolean"
        ? o.verifyBeforeOutreach
        : DEFAULTS.verifyBeforeOutreach,
  };
}

export async function getVerificationSettings(): Promise<VerificationSettings> {
  const row = await prisma.setting.findUnique({
    where: { key: VERIFICATION_SETTING_KEY },
  });
  return parseVerificationSettings(row?.value);
}

export type PublicProviderInfo = {
  id: ProviderId;
  enabled: boolean;
  configured: boolean;
  hint: string;
};

export type PublicVerificationSettings = Omit<VerificationSettings, "providers"> & {
  providers: PublicProviderInfo[];
};

export function toPublicSettings(
  settings: VerificationSettings,
): PublicVerificationSettings {
  return {
    useMockProvider: settings.useMockProvider,
    order: settings.order,
    monthlyCreditBudget: settings.monthlyCreditBudget,
    dailyCap: settings.dailyCap,
    perUserDailyCap: settings.perUserDailyCap,
    reVerifyDays: settings.reVerifyDays,
    verifyBeforeOutreach: settings.verifyBeforeOutreach,
    providers: PROVIDER_IDS.map((id) => {
      const p = settings.providers[id];
      const mask = maskSecret(p.apiKeyEncrypted);
      return {
        id,
        enabled: p.enabled,
        configured: mask.configured,
        hint: mask.hint,
      };
    }),
  };
}

export type VerificationSettingsPatch = {
  useMockProvider?: boolean;
  order?: ProviderId[];
  monthlyCreditBudget?: number;
  dailyCap?: number;
  perUserDailyCap?: number;
  reVerifyDays?: number;
  verifyBeforeOutreach?: boolean;
  providers?: Partial<
    Record<
      ProviderId,
      {
        enabled?: boolean;
        apiKey?: string | null;
        clearKey?: boolean;
      }
    >
  >;
};

export async function saveVerificationSettings(
  patch: VerificationSettingsPatch,
): Promise<VerificationSettings> {
  const current = await getVerificationSettings();
  const next: VerificationSettings = {
    ...current,
    useMockProvider: patch.useMockProvider ?? current.useMockProvider,
    order: patch.order ?? current.order,
    monthlyCreditBudget: patch.monthlyCreditBudget ?? current.monthlyCreditBudget,
    dailyCap: patch.dailyCap ?? current.dailyCap,
    perUserDailyCap: patch.perUserDailyCap ?? current.perUserDailyCap,
    reVerifyDays: patch.reVerifyDays ?? current.reVerifyDays,
    verifyBeforeOutreach:
      patch.verifyBeforeOutreach ?? current.verifyBeforeOutreach,
    providers: { ...current.providers },
  };

  if (patch.providers) {
    for (const id of PROVIDER_IDS) {
      const p = patch.providers[id];
      if (!p) continue;
      const cur = next.providers[id];
      let apiKeyEncrypted = cur.apiKeyEncrypted;
      if (p.clearKey) apiKeyEncrypted = "";
      else if (typeof p.apiKey === "string" && p.apiKey.trim()) {
        apiKeyEncrypted = encryptSecret(p.apiKey.trim());
      }
      next.providers[id] = {
        enabled: p.enabled ?? cur.enabled,
        apiKeyEncrypted,
      };
    }
  }

  await prisma.setting.upsert({
    where: { key: VERIFICATION_SETTING_KEY },
    create: { key: VERIFICATION_SETTING_KEY, value: next },
    update: { value: next },
  });
  return next;
}

export function decryptProviderKey(settings: VerificationSettings, id: ProviderId): string {
  const enc = settings.providers[id].apiKeyEncrypted;
  if (!enc) return "";
  return decryptSecret(enc);
}
