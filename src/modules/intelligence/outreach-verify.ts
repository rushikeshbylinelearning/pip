import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getVerificationSettings } from "@/modules/intelligence/verification-settings";
import { startVerifyEmailsJob } from "@/modules/intelligence/verify-emails-job";

export async function maybeVerifyBeforeOutreach(
  session: SessionUser,
  prospectIds: string[],
): Promise<string | null> {
  if (!prospectIds.length) return null;
  const settings = await getVerificationSettings();
  if (!settings.verifyBeforeOutreach) return null;

  const emails = await prisma.prospectEmail.findMany({
    where: {
      prospectId: { in: prospectIds },
      prospect: { deletedAt: null },
      status: { notIn: ["INVALID", "DISPOSABLE", "WEBMAIL", "BOUNCED"] },
    },
    select: { id: true },
  });
  if (!emails.length) return null;

  return startVerifyEmailsJob(session, {
    total: emails.length,
    prospectEmailIds: emails.map((e) => e.id),
    confirmed: true,
  });
}
