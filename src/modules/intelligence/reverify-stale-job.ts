import { prisma } from "@/lib/db";
import { getVerificationSettings } from "@/modules/intelligence/verification-settings";
import { startVerifyEmailsJob } from "@/modules/intelligence/verify-emails-job";
import { isStale } from "@/modules/intelligence/verification-policy";

export async function runReverifyStaleJob(): Promise<{ queued: number }> {
  const settings = await getVerificationSettings();
  const now = new Date();

  const rows = await prisma.prospectEmail.findMany({
    where: {
      prospect: {
        deletedAt: null,
        campaignProspects: { some: { campaign: { active: true } } },
      },
      OR: [
        { nextVerifyAt: { lte: now } },
        {
          AND: [
            { nextVerifyAt: null },
            { lastVerifiedAt: { not: null } },
          ],
        },
      ],
    },
    select: {
      id: true,
      lastVerifiedAt: true,
      nextVerifyAt: true,
    },
    take: 5000,
  });

  const ids = rows
    .filter((r) =>
      isStale(r.nextVerifyAt, r.lastVerifiedAt, settings.reVerifyDays, now),
    )
    .map((r) => r.id);

  if (!ids.length) return { queued: 0 };

  const systemUser = await prisma.user.findFirst({
    where: { role: "ADMIN", active: true },
    select: { id: true, role: true, email: true, name: true },
  });
  if (!systemUser) return { queued: 0 };

  await startVerifyEmailsJob(
    {
      id: systemUser.id,
      email: systemUser.email,
      name: systemUser.name,
      role: systemUser.role,
    },
    {
      total: ids.length,
      prospectEmailIds: ids,
      confirmed: true,
    },
  );

  return { queued: ids.length };
}
