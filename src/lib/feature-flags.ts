import { prisma } from "@/lib/db";

const ENV_KEY = "ENABLE_PAID_ENRICHMENT";

/** Paid finder/verification providers and credit UI (default off). */
export function paidEnrichmentEnabledFromEnv(): boolean {
  const v = process.env[ENV_KEY];
  return v === "1" || v === "true" || v === "TRUE";
}

let cached: { at: number; value: boolean } | null = null;

export async function isPaidEnrichmentEnabled(): Promise<boolean> {
  if (paidEnrichmentEnabledFromEnv()) return true;
  if (cached && Date.now() - cached.at < 30_000) return cached.value;
  try {
    const row = await prisma.setting.findUnique({
      where: { key: "ENABLE_PAID_ENRICHMENT" },
    });
    const value = row?.value === true || row?.value === "true";
    cached = { at: Date.now(), value };
    return value;
  } catch {
    return false;
  }
}

export function clearPaidEnrichmentCache() {
  cached = null;
}

export async function setPaidEnrichmentEnabled(enabled: boolean): Promise<void> {
  await prisma.setting.upsert({
    where: { key: "ENABLE_PAID_ENRICHMENT" },
    create: { key: "ENABLE_PAID_ENRICHMENT", value: enabled },
    update: { value: enabled },
  });
  clearPaidEnrichmentCache();
}