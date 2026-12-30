import type { DbTransactionClient } from "@/lib/db";
import { normalizeOrgName } from "@/lib/normalize";
import { activeOrganizationWhere } from "@/modules/organizations/active-org";
import {
  linkWebsiteDomainForOrg,
  linkDomainWithEvidence,
} from "@/modules/organizations/domain-service";
import {
  isBlockedOrganizationDomain,
  parseWebsiteDomain,
} from "@/modules/intelligence/domains";
import type { NormalizedProspectRow } from "@/modules/imports/staging/types";
import type { Prisma } from "@prisma/client";

type Tx = DbTransactionClient;

async function ensureAlias(
  tx: Tx,
  organizationId: string,
  name: string,
  source: "IMPORT" | "MANUAL" | "MERGE" = "IMPORT",
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  const normalizedName = normalizeOrgName(trimmed);
  if (!normalizedName) return;
  await tx.organizationAlias.upsert({
    where: {
      organizationId_normalizedName: { organizationId, normalizedName },
    },
    create: {
      organizationId,
      name: trimmed,
      normalizedName,
      source,
    },
    update: {},
  });
}

export async function resolveOrganizationByDomainOrName(
  tx: Tx,
  input: {
    domain?: string | null;
    name?: string | null;
    website?: string | null;
  },
): Promise<{ id: string } | null> {
  const domain = input.domain?.trim().toLowerCase() || null;
  const name = input.name?.trim() || null;

  if (domain && !isBlockedOrganizationDomain(domain)) {
    const byDomain = await tx.organizationDomain.findUnique({
      where: { domain },
      select: { organizationId: true, organization: { select: { mergedIntoId: true } } },
    });
    if (byDomain && !byDomain.organization.mergedIntoId) {
      return { id: byDomain.organizationId };
    }
    const legacy = await tx.organization.findFirst({
      where: { domain, ...activeOrganizationWhere },
      select: { id: true },
    });
    if (legacy) return legacy;
  }

  if (name) {
    const normalizedName = normalizeOrgName(name);
    const byNorm = await tx.organization.findFirst({
      where: { normalizedName, ...activeOrganizationWhere },
      select: { id: true },
    });
    if (byNorm) return byNorm;

    const alias = await tx.organizationAlias.findFirst({
      where: { normalizedName, organization: activeOrganizationWhere },
      select: { organizationId: true },
    });
    if (alias) return { id: alias.organizationId };
  }

  return null;
}

export async function ensureOrganizationWithIncoming(
  tx: Tx,
  cache: Map<string, string>,
  incoming: NormalizedProspectRow,
): Promise<string | null> {
  const domain =
    incoming.organizationDomain?.trim().toLowerCase() ||
    parseWebsiteDomain(incoming.organizationWebsite) ||
    null;
  const name = incoming.organization?.trim() || domain || null;
  if (!name && !domain) return null;

  const cacheKey = domain ?? normalizeOrgName(name!);
  const cached = cache.get(cacheKey);
  if (cached) {
    await fillOrganizationEmpty(tx, cached, incoming);
    if (name) await ensureAlias(tx, cached, name);
    return cached;
  }

  const resolved = await resolveOrganizationByDomainOrName(tx, {
    domain,
    name: incoming.organization,
    website: incoming.organizationWebsite,
  });

  let orgId: string;
  if (resolved) {
    orgId = resolved.id;
    await fillOrganizationEmpty(tx, orgId, incoming);
    if (name) await ensureAlias(tx, orgId, name);
  } else {
    const displayName = name!;
    const created = await tx.organization.create({
      data: {
        name: displayName,
        normalizedName: normalizeOrgName(displayName),
        domain: domain && !isBlockedOrganizationDomain(domain) ? domain : undefined,
        industry: incoming.organizationIndustry,
        sizeRange: incoming.organizationSizeRange,
        website: incoming.organizationWebsite,
        address: incoming.organizationAddress,
        country: incoming.country ?? undefined,
        city: incoming.city ?? undefined,
      },
    });
    orgId = created.id;
    await ensureAlias(tx, orgId, displayName);

    if (domain && !isBlockedOrganizationDomain(domain)) {
      await linkDomainWithEvidence(tx, {
        organizationId: orgId,
        domain,
        evidenceType: "IMPORT_COLUMN",
        source: "IMPORT_COLUMN",
        domainType: "PRIMARY_EMAIL",
      });
    }
  }

  if (incoming.organizationWebsite) {
    await linkWebsiteDomainForOrg(tx, orgId, incoming.organizationWebsite);
  }

  if (domain && !isBlockedOrganizationDomain(domain)) {
    await linkDomainWithEvidence(tx, {
      organizationId: orgId,
      domain,
      evidenceType: "IMPORT_COLUMN",
      source: "IMPORT_COLUMN",
    });
  }

  cache.set(cacheKey, orgId);
  return orgId;
}

async function fillOrganizationEmpty(
  tx: Tx,
  orgId: string,
  incoming: NormalizedProspectRow,
) {
  const org = await tx.organization.findUnique({ where: { id: orgId } });
  if (!org) return;
  const updates: Prisma.OrganizationUpdateInput = {};
  if (incoming.organizationIndustry && !org.industry) {
    updates.industry = incoming.organizationIndustry;
  }
  if (incoming.organizationSizeRange && !org.sizeRange) {
    updates.sizeRange = incoming.organizationSizeRange;
  }
  if (incoming.organizationWebsite && !org.website) {
    updates.website = incoming.organizationWebsite;
  }
  if (incoming.organizationAddress && !org.address) {
    updates.address = incoming.organizationAddress;
  }
  if (incoming.country && !org.country) updates.country = incoming.country;
  if (incoming.city && !org.city) updates.city = incoming.city;
  if (Object.keys(updates).length) {
    await tx.organization.update({ where: { id: orgId }, data: updates });
  }
}