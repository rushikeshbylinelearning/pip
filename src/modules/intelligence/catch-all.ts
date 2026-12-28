import { prisma } from "@/lib/db";
import { setDomainCatchAll } from "@/modules/intelligence/domain-cache";
import { extractDomain } from "@/lib/normalize";

export const CATCH_ALL_REUSE_DAYS = 90;

export async function markDomainCatchAll(domain: string, at = new Date()): Promise<void> {
  const d = domain.toLowerCase();
  await setDomainCatchAll(d, true);
  await prisma.organizationDomain.updateMany({
    where: { domain: d },
    data: { isCatchAll: true, catchAllDetectedAt: at },
  });
}

export async function getCatchAllReuse(
  emailOrDomain: string,
  reuseDays = CATCH_ALL_REUSE_DAYS,
  now = new Date(),
): Promise<{ isCatchAll: boolean; detectedAt: Date | null }> {
  const maybeEmail = emailOrDomain.includes("@")
    ? extractDomain(emailOrDomain)
    : emailOrDomain.toLowerCase();
  if (!maybeEmail) return { isCatchAll: false, detectedAt: null };

  const cutoff = new Date(now.getTime() - reuseDays * 24 * 60 * 60 * 1000);

  const org = await prisma.organizationDomain.findUnique({
    where: { domain: maybeEmail },
    select: { isCatchAll: true, catchAllDetectedAt: true },
  });
  if (org?.isCatchAll) {
    const at = org.catchAllDetectedAt;
    if (!at || at >= cutoff) {
      return { isCatchAll: true, detectedAt: at };
    }
  }

  const cache = await prisma.domainCache.findUnique({
    where: { domain: maybeEmail },
    select: { isCatchAll: true, checkedAt: true },
  });
  if (cache?.isCatchAll && cache.checkedAt >= cutoff) {
    return { isCatchAll: true, detectedAt: cache.checkedAt };
  }

  return { isCatchAll: false, detectedAt: null };
}
