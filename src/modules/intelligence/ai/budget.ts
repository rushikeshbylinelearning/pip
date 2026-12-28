import { prisma } from "@/lib/db";
import type { AiSettings } from "@/modules/intelligence/ai-settings";
import { monthStart } from "@/modules/intelligence/verification-budget";

export function canRunAi(
  settings: { enabled: boolean },
  budget: { exhausted: boolean },
): boolean {
  return settings.enabled && !budget.exhausted;
}

export type AiBudgetSnapshot = {
  monthlyTokens: number;
  monthlyTokenBudget: number;
  monthlyCostUsd: number;
  monthlyCostBudgetUsd: number;
  remainingTokens: number;
  remainingCostUsd: number;
  exhausted: boolean;
};

export async function getAiBudgetSnapshot(
  settings: AiSettings,
  now = new Date(),
): Promise<AiBudgetSnapshot> {
  const since = monthStart(now);
  const agg = await prisma.aiCall.aggregate({
    where: { createdAt: { gte: since }, cacheHit: false },
    _sum: { tokenUsage: true, costUsd: true },
  });
  const monthlyTokens = agg._sum.tokenUsage ?? 0;
  const monthlyCostUsd = agg._sum.costUsd ?? 0;
  const remainingTokens = Math.max(0, settings.monthlyTokenBudget - monthlyTokens);
  const remainingCostUsd = Math.max(0, settings.monthlyCostBudgetUsd - monthlyCostUsd);
  return {
    monthlyTokens,
    monthlyTokenBudget: settings.monthlyTokenBudget,
    monthlyCostUsd,
    monthlyCostBudgetUsd: settings.monthlyCostBudgetUsd,
    remainingTokens,
    remainingCostUsd,
    exhausted: remainingTokens <= 0 || remainingCostUsd <= 0,
  };
}
