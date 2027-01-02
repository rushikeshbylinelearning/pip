import { prisma, type DbTransactionClient } from "@/lib/db";
import { extractDomain } from "@/lib/normalize";
import {
  classifyWebsiteOnlyDomain,
  detectMxProvider,
  DOMAIN_RECENCY_MONTHS,
  isBlockedOrganizationDomain,
  orgPairKey,
  parseWebsiteDomain,
  recomputePrimaryDomain,
  type DomainEmailStats,
  type DomainRowState,
} from "@/modules/intelligence/domains";
import { getDomainDnsInfo } from "@/modules/intelligence/verify";
import type {
  DomainEvidenceType,
  OrganizationDomainSource,
  OrganizationDomainType,
} from "@prisma/client";

type Tx = DbTransactionClient;

function monthsAgo(months: number): Date {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d;
}

export async function getPrimaryDomainForOrganization(
  organizationId: string,
): Promise<string | null> {
  const row = await prisma.organizationDomain.findFirst({
    where: { organizationId, isPrimary: true },
    select: { domain: true },
  });
  if (row) return row.domain;
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { domain: true },
  });
  return org?.domain?.toLowerCase() ?? null;
}

export async function getCurrentDomainsForOrganization(
  organizationId: string,
): Promise<string[]> {
  const rows = await prisma.organizationDomain.findMany({
    where: { organizationId, isCurrent: true },
    orderBy: [{ isPrimary: "desc" }, { domain: "asc" }],
    select: { domain: true },
  });
  if (rows.length) return rows.map((r) => r.domain);
  const primary = await getPrimaryDomainForOrganization(organizationId);
  return primary ? [primary] : [];
}

export async function syncOrganizationDomainMirror(
  tx: Tx,
  organizationId: string,
): Promise<void> {
  const primary = await tx.organizationDomain.findFirst({
    where: { organizationId, isPrimary: true },
    select: { domain: true },
  });
  await tx.organization.update({
    where: { id: organizationId },
    data: { domain: primary?.domain ?? null },
  });
}

async function buildEmailStatsForOrg(
  tx: Tx,
  organizationId: string,
): Promise<Map<string, DomainEmailStats>> {
  const cutoff = monthsAgo(DOMAIN_RECENCY_MONTHS);
  const rows = await tx.$queryRaw<
    {
      domain: string;
      total: bigint;
      recent: bigint;
      firstSeen: Date | null;
      lastSeen: Date | null;
    }[]
  >`
    SELECT
      lower(split_part(pe."normalizedEmail", '@', 2)) AS domain,
      COUNT(*)::bigint AS total,
      COUNT(*) FILTER (WHERE pe."createdAt" >= ${cutoff})::bigint AS recent,
      MIN(pe."createdAt") AS "firstSeen",
      MAX(pe."createdAt") AS "lastSeen"
    FROM "ProspectEmail" pe
    INNER JOIN "Prospect" p ON p.id = pe."prospectId"
    WHERE p."organizationId" = ${organizationId}::uuid
      AND p."deletedAt" IS NULL
      AND pe."normalizedEmail" LIKE '%@%'
    GROUP BY lower(split_part(pe."normalizedEmail", '@', 2))
  `;
  const map = new Map<string, DomainEmailStats>();
  for (const r of rows) {
    const d = r.domain;
    if (isBlockedOrganizationDomain(d)) continue;
    map.set(d, {
      domain: d,
      emailCountRecent: Number(r.recent),
      emailCountTotal: Number(r.total),
      lastSeenAt: r.lastSeen,
    });
  }
  return map;
}

export async function recomputeOrganizationDomains(
  organizationId: string,
  txIn?: Tx,
): Promise<void> {
  const run = async (tx: Tx) => {
    const org = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { website: true },
    });
    if (!org) return;

    const domainRows = await tx.organizationDomain.findMany({
      where: { organizationId },
    });
    const stats = await buildEmailStatsForOrg(tx, organizationId);
    const websiteDomain = parseWebsiteDomain(org.website);

    const rawStats = await tx.$queryRaw<
      {
        domain: string;
        total: bigint;
        firstSeen: Date | null;
        lastSeen: Date | null;
      }[]
    >`
      SELECT
        lower(split_part(pe."normalizedEmail", '@', 2)) AS domain,
        COUNT(*)::bigint AS total,
        MIN(pe."createdAt") AS "firstSeen",
        MAX(pe."createdAt") AS "lastSeen"
      FROM "ProspectEmail" pe
      INNER JOIN "Prospect" p ON p.id = pe."prospectId"
      WHERE p."organizationId" = ${organizationId}::uuid
        AND p."deletedAt" IS NULL
      GROUP BY 1
    `;
    for (const rs of rawStats) {
      if (!domainRows.some((r) => r.domain === rs.domain)) continue;
      await tx.organizationDomain.updateMany({
        where: { organizationId, domain: rs.domain },
        data: {
          emailCount: Number(rs.total),
          firstSeenAt: rs.firstSeen,
          lastSeenAt: rs.lastSeen,
        },
      });
    }

    const states: DomainRowState[] = domainRows.map((r) => ({
      domain: r.domain,
      isPrimary: r.isPrimary,
      isCurrent: r.isCurrent,
      manualPrimary: r.manualPrimary,
      type: r.type,
    }));

    const { primaryDomain, legacyDomains } = recomputePrimaryDomain({
      domains: states,
      stats,
      websiteDomain,
    });

    await tx.organizationDomain.updateMany({
      where: { organizationId },
      data: { isPrimary: false },
    });

    if (primaryDomain) {
      await tx.organizationDomain.updateMany({
        where: { organizationId, domain: primaryDomain },
        data: { isPrimary: true, type: "PRIMARY_EMAIL", isCurrent: true },
      });
    }

    for (const leg of legacyDomains) {
      await tx.organizationDomain.updateMany({
        where: { organizationId, domain: leg },
        data: { type: "LEGACY", isCurrent: false, isPrimary: false },
      });
    }

    await syncOrganizationDomainMirror(tx, organizationId);
  };

  if (txIn) await run(txIn);
  else await prisma.$transaction(run);
}

type LinkEvidenceInput = {
  organizationId: string;
  domain: string;
  evidenceType: DomainEvidenceType;
  source: OrganizationDomainSource;
  importId?: string | null;
  userId?: string | null;
  prospectEmailId?: string | null;
  detail?: object;
  domainType?: OrganizationDomainType;
};

export async function linkDomainWithEvidence(
  tx: Tx,
  input: LinkEvidenceInput,
): Promise<
  | { ok: true; organizationDomainId: string }
  | { ok: false; reason: "blocked" | "shared_domain"; existingOrgId?: string }
> {
  const domain = input.domain.trim().toLowerCase();
  if (isBlockedOrganizationDomain(domain)) {
    return { ok: false, reason: "blocked" };
  }

  const existing = await tx.organizationDomain.findUnique({
    where: { domain },
    select: { id: true, organizationId: true },
  });

  if (existing && existing.organizationId !== input.organizationId) {
    await upsertOrgDuplicateForSharedDomain(
      tx,
      existing.organizationId,
      input.organizationId,
      domain,
    );
    return {
      ok: false,
      reason: "shared_domain",
      existingOrgId: existing.organizationId,
    };
  }

  let orgDomainId = existing?.id;
  if (!orgDomainId) {
    const emailDomains = await tx.organizationDomain.findMany({
      where: { organizationId: input.organizationId },
      select: { domain: true },
    });
    const type =
      input.domainType ??
      (input.evidenceType === "WEBSITE_MATCH" &&
      classifyWebsiteOnlyDomain(
        domain,
        emailDomains.map((d) => d.domain),
      )
        ? "WEBSITE_ONLY"
        : "SECONDARY_EMAIL");

    const created = await tx.organizationDomain.create({
      data: {
        organizationId: input.organizationId,
        domain,
        source: input.source,
        type,
        isPrimary: false,
        isCurrent: true,
      },
    });
    orgDomainId = created.id;
  }

  await tx.domainEvidence.create({
    data: {
      organizationDomainId: orgDomainId,
      type: input.evidenceType,
      prospectEmailId: input.prospectEmailId ?? null,
      importId: input.importId ?? null,
      userId: input.userId ?? null,
      detail: (input.detail ?? {}) as object,
    },
  });

  return { ok: true, organizationDomainId: orgDomainId };
}

async function upsertOrgDuplicateForSharedDomain(
  tx: Tx,
  orgA: string,
  orgB: string,
  domain: string,
): Promise<void> {
  const [a, b] = orgPairKey(orgA, orgB);
  await tx.orgDuplicateCandidate.upsert({
    where: { orgAId_orgBId: { orgAId: a, orgBId: b } },
    create: {
      orgAId: a,
      orgBId: b,
      score: 90,
      reasons: [{ rule: "shared_domain", points: 90, domain }],
      status: "OPEN",
    },
    update: {
      score: { set: 90 },
      reasons: [{ rule: "shared_domain", points: 90, domain }],
    },
  });
}

export async function recordProspectEmailDomainEvidence(
  tx: Tx,
  params: {
    organizationId: string;
    prospectEmailId: string;
    email: string;
    importId?: string | null;
  },
): Promise<void> {
  const domain = extractDomain(params.email);
  if (!domain || isBlockedOrganizationDomain(domain)) return;

  const link = await linkDomainWithEvidence(tx, {
    organizationId: params.organizationId,
    domain,
    evidenceType: "PROSPECT_EMAIL",
    source: "EMAIL_EVIDENCE",
    prospectEmailId: params.prospectEmailId,
    importId: params.importId,
  });

  if (link.ok) {
    await recomputeOrganizationDomains(params.organizationId, tx);
  }
}

export async function linkWebsiteDomainForOrg(
  tx: Tx,
  organizationId: string,
  website: string | null | undefined,
  importId?: string | null,
): Promise<void> {
  const domain = parseWebsiteDomain(website);
  if (!domain) return;
  const link = await linkDomainWithEvidence(tx, {
    organizationId,
    domain,
    evidenceType: "WEBSITE_MATCH",
    source: importId ? "IMPORT_COLUMN" : "WEBSITE",
    importId,
    domainType: "WEBSITE_ONLY",
  });
  if (link.ok) {
    await recomputeOrganizationDomains(organizationId, tx);
  }
}

export async function checkOrganizationDomainsBatch(
  domains: string[],
): Promise<number> {
  const unique = [...new Set(domains.map((d) => d.toLowerCase()))];
  const concurrency = 6;
  let updated = 0;
  for (let i = 0; i < unique.length; i += concurrency) {
    const slice = unique.slice(i, i + concurrency);
    const results = await Promise.all(
      slice.map(async (d): Promise<number> => {
        const info = await getDomainDnsInfo(d);
        if (info.timedOut) return 0;
        const provider = detectMxProvider(info.mxHosts);
        const cacheCatchAll = info.isCatchAll ?? null;
        await prisma.organizationDomain.updateMany({
          where: { domain: d },
          data: {
            hasMx: info.hasMx,
            mxProvider: provider,
            isCatchAll: cacheCatchAll,
            lastCheckedAt: new Date(),
          },
        });
        return 1;
      }),
    );
    updated += results.reduce((sum, n) => sum + n, 0);
  }
  return updated;
}