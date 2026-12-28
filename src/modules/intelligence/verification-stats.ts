import { prisma } from "@/lib/db";
import { getBudgetSnapshot } from "@/modules/intelligence/verification-budget";
import { getVerificationSettings } from "@/modules/intelligence/verification-settings";
import { JOB_VERIFY_EMAILS } from "@/lib/queue";
import { monthStart } from "@/modules/intelligence/verification-budget";

export async function getVerificationDashboard(userId?: string) {
  const settings = await getVerificationSettings();
  const budget = await getBudgetSnapshot(settings, userId);
  const since = monthStart();

  const groups = await prisma.emailVerification.groupBy({
    by: ["result"],
    where: { createdAt: { gte: since }, stage: "PROVIDER" },
    _count: { _all: true },
  });
  const breakdown: Record<string, number> = {};
  for (const g of groups) {
    breakdown[g.result] = g._count._all;
  }

  const recentJobs = await prisma.backgroundJob.findMany({
    where: { type: JOB_VERIFY_EMAILS },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  return {
    budget,
    breakdown,
    recentJobs: recentJobs.map((j) => ({
      id: j.id,
      status: j.status,
      total: j.total,
      processed: j.processed,
      errors: j.errors,
      createdAt: j.createdAt.toISOString(),
      payload: j.payload,
    })),
  };
}
