import { prisma } from "@/lib/db";

export const DOMAIN_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type DomainCacheRecord = {
  domain: string;
  hasMx: boolean;
  mxHosts: string[];
  isCatchAll: boolean | null;
  resolves: boolean;
  checkedAt: Date;
};

export async function getCachedDomain(
  domain: string,
): Promise<DomainCacheRecord | null> {
  const row = await prisma.domainCache.findUnique({
    where: { domain: domain.toLowerCase() },
  });
  if (!row) return null;
  const age = Date.now() - row.checkedAt.getTime();
  if (age > DOMAIN_CACHE_TTL_MS) return null;
  return {
    domain: row.domain,
    hasMx: row.hasMx,
    mxHosts: (row.mxHosts as string[]) ?? [],
    isCatchAll: row.isCatchAll,
    resolves: row.resolves,
    checkedAt: row.checkedAt,
  };
}

export async function upsertDomainCache(input: {
  domain: string;
  hasMx: boolean;
  mxHosts: string[];
  resolves: boolean;
  isCatchAll?: boolean | null;
}): Promise<void> {
  const domain = input.domain.toLowerCase();
  const existing = await prisma.domainCache.findUnique({ where: { domain } });
  const preserveCatchAll =
    input.isCatchAll === undefined && existing?.isCatchAll === true;

  await prisma.domainCache.upsert({
    where: { domain },
    create: {
      domain,
      hasMx: input.hasMx,
      mxHosts: input.mxHosts,
      resolves: input.resolves,
      isCatchAll: input.isCatchAll ?? null,
      checkedAt: new Date(),
    },
    update: {
      hasMx: input.hasMx,
      mxHosts: input.mxHosts,
      resolves: input.resolves,
      checkedAt: new Date(),
      isCatchAll: preserveCatchAll
        ? true
        : input.isCatchAll !== undefined
          ? input.isCatchAll
          : existing?.isCatchAll ?? null,
    },
  });
}

export async function setDomainCatchAll(
  domain: string,
  isCatchAll: boolean,
): Promise<void> {
  const key = domain.toLowerCase();
  await prisma.domainCache.upsert({
    where: { domain: key },
    create: {
      domain: key,
      hasMx: false,
      mxHosts: [],
      resolves: false,
      isCatchAll,
      checkedAt: new Date(),
    },
    update: { isCatchAll },
  });
}