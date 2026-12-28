import { prisma } from "@/lib/db";
import type { VerificationSettings } from "@/modules/intelligence/verification-settings";

export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function dayStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function creditsUsedSince(since: Date): Promise<number> {
  const agg = await prisma.emailVerification.aggregate({
    where: {
      createdAt: { gte: since },
      costCredits: { gt: 0 },
    },
    _sum: { costCredits: true },
  });
  return agg._sum.costCredits ?? 0;
}

export async function creditsUsedByUserSince(
  userId: string,
  since: Date,
): Promise<number> {
  const agg = await prisma.emailVerification.aggregate({
    where: {
      createdAt: { gte: since },
      requestedById: userId,
      costCredits: { gt: 0 },
    },
    _sum: { costCredits: true },
  });
  return agg._sum.costCredits ?? 0;
}

export type BudgetSnapshot = {
  monthlyUsed: number;
  monthlyBudget: number;
  monthlyRemaining: number;
  dailyUsed: number;
  dailyCap: number;
  dailyRemaining: number;
  userDailyUsed: number;
  perUserDailyCap: number;
  userDailyRemaining: number;
  remaining: number;
};

export async function getBudgetSnapshot(
  settings: VerificationSettings,
  userId?: string,
  now = new Date(),
): Promise<BudgetSnapshot> {
  const monthlyUsed = await creditsUsedSince(monthStart(now));
  const dailyUsed = await creditsUsedSince(dayStart(now));
  const userDailyUsed = userId
    ? await creditsUsedByUserSince(userId, dayStart(now))
    : 0;
  const monthlyRemaining = Math.max(0, settings.monthlyCreditBudget - monthlyUsed);
  const dailyRemaining = Math.max(0, settings.dailyCap - dailyUsed);
  const userDailyRemaining = userId
    ? Math.max(0, settings.perUserDailyCap - userDailyUsed)
    : settings.perUserDailyCap;
  return {
    monthlyUsed,
    monthlyBudget: settings.monthlyCreditBudget,
    monthlyRemaining,
    dailyUsed,
    dailyCap: settings.dailyCap,
    dailyRemaining,
    userDailyUsed,
    perUserDailyCap: settings.perUserDailyCap,
    userDailyRemaining,
    remaining: Math.min(monthlyRemaining, dailyRemaining, userDailyRemaining),
  };
}

export function budgetExhausted(snap: BudgetSnapshot): boolean {
  return snap.remaining <= 0;
}
