import { prisma } from "@/lib/db";
import { getAiSettings } from "@/modules/intelligence/ai-settings";
import { estimateCallCostUsd } from "./cost";
import { getAiBudgetSnapshot } from "./budget";
import { detectAiTriggers, type DomainHint } from "./triggers";

export async function estimateAiForProspects(
  rows: Array<{
    firstName: string;
    lastName: string;
    organizationId: string | null;
    domain: string | null;
  }>,
): Promise<{
  enabled: boolean;
  triggered: number;
  estimatedCalls: number;
  estimatedCostUsd: number;
  remainingCostUsd: number;
  remainingTokens: number;
}> {
  const settings = await getAiSettings();
  if (!settings.enabled) {
    return {
      enabled: false,
      triggered: 0,
      estimatedCalls: 0,
      estimatedCostUsd: 0,
      remainingCostUsd: 0,
      remainingTokens: 0,
    };
  }
  const budget = await getAiBudgetSnapshot(settings);
  const orgIds = [...new Set(rows.map((r) => r.organizationId).filter(Boolean))] as string[];
  const orgs = orgIds.length
    ? await prisma.organization.findMany({
        where: { id: { in: orgIds } },
        select: {
          id: true,
          website: true,
          orgDomains: {
            where: { isCurrent: true },
            select: { domain: true, type: true, isCurrent: true, emailCount: true },
          },
          emailPatterns: {
            select: { domain: true, status: true },
          },
        },
      })
    : [];
  const orgMap = new Map(orgs.map((o) => [o.id, o]));
  let triggered = 0;
  let calls = 0;
  for (const row of rows) {
    if (!row.domain) continue;
    const org = row.organizationId ? orgMap.get(row.organizationId) : undefined;
    const domains: DomainHint[] = (org?.orgDomains ?? []).map((d) => ({
      domain: d.domain,
      type: d.type,
      isCurrent: d.isCurrent,
      emailCount: d.emailCount,
    }));
    const statuses = (org?.emailPatterns ?? [])
      .filter((p) => p.domain === row.domain)
      .map((p) => p.status);
    const websiteHost = hostFromWebsite(org?.website);
    const triggers = detectAiTriggers({
      first: row.firstName,
      last: row.lastName,
      conflicted: statuses.includes("CONFLICTED"),
      patternStatuses: statuses,
      currentDomains:
        domains.length > 0
          ? domains
          : [{ domain: row.domain, type: "PRIMARY_EMAIL", isCurrent: true, emailCount: 0 }],
      websiteHost,
    });
    if (triggers.length) {
      triggered += 1;
      calls += triggers.length;
    }
  }
  const costEach = estimateCallCostUsd(
    settings.useMockProvider ? "mock" : settings.provider,
  );
  return {
    enabled: true,
    triggered,
    estimatedCalls: calls,
    estimatedCostUsd: Number((calls * costEach).toFixed(4)),
    remainingCostUsd: budget.remainingCostUsd,
    remainingTokens: budget.remainingTokens,
  };
}

function hostFromWebsite(website: string | null | undefined): string | null {
  if (!website) return null;
  try {
    const u = new URL(website.includes("://") ? website : `https://${website}`);
    return u.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return website.replace(/^www\./, "").toLowerCase();
  }
}
