import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isLowEvidence } from "@/modules/intelligence/patterns";
import { prospectVisibilityWhere } from "@/modules/prospects/service";

export async function getOrganizationPatternDetail(
  organizationId: string,
  session?: SessionUser,
) {
  const visibility = session ? await prospectVisibilityWhere(session) : {};
  const visibleProspectWhere = { deletedAt: null, ...visibility };
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      name: true,
      domain: true,
      type: true,
      country: true,
      city: true,
      parentId: true,
      parent: { select: { id: true, name: true } },
      industry: true,
      sizeRange: true,
      website: true,
      address: true,
      orgDomains: {
        orderBy: [{ isPrimary: "desc" }, { domain: "asc" }],
        include: {
          _count: { select: { evidence: true } },
          evidence: {
            where: { type: "IMPORT_COLUMN" },
            take: 1,
            select: { importId: true },
          },
        },
      },
      genericEmails: true,
      notes: true,
      aliases: { orderBy: { createdAt: "asc" } },
      children: {
        where: { mergedIntoId: null },
        select: {
          id: true,
          name: true,
          domain: true,
          _count: { select: { prospects: { where: visibleProspectWhere } } },
          emailPatterns: {
            where: { status: "ACTIVE" },
            orderBy: { confidence: "desc" },
            take: 1,
          },
        },
      },
      emailPatterns: {
        orderBy: [{ domain: "asc" }, { confidence: "desc" }],
        include: {
          evidence: {
            where: { prospect: visibleProspectWhere },
            take: 8,
            orderBy: { observedAt: "desc" },
            include: {
              prospect: {
                select: { id: true, firstName: true, lastName: true },
              },
            },
          },
        },
      },
      patternAnalysisRuns: {
        orderBy: { startedAt: "desc" },
        take: 10,
      },
      _count: { select: { prospects: { where: visibleProspectWhere } } },
    },
  });
  if (!org) return null;

  const emailStats = await prisma.prospectEmail.groupBy({
    by: ["status"],
    where: {
      prospect: { organizationId, ...visibleProspectWhere },
    },
    _count: { _all: true },
  });
  const statusCounts: Record<string, number> = {};
  let emailsKnown = 0;
  for (const row of emailStats) {
    statusCounts[row.status] = row._count._all;
    emailsKnown += row._count._all;
  }

  const prospectsWithoutEmail = await prisma.prospect.count({
    where: {
      organizationId,
      ...visibleProspectWhere,
      emails: { none: {} },
    },
  });

  const lastRun = org.patternAnalysisRuns[0] ?? null;

  const patternsByDomain = new Map<string, typeof org.emailPatterns>();
  for (const p of org.emailPatterns) {
    const list = patternsByDomain.get(p.domain) ?? [];
    list.push(p);
    patternsByDomain.set(p.domain, list);
  }

  const domainSections = org.orgDomains.map((d) => {
    const patterns = (patternsByDomain.get(d.domain) ?? []).map((p) => ({
      id: p.id,
      pattern: p.pattern,
      status: p.status,
      confidence: p.confidence,
      matchCount: p.matchCount,
      sampleSize: p.sampleSize,
      recentMatchCount: p.recentMatchCount,
      recentSampleSize: p.recentSampleSize,
      lastObservedAt: p.lastObservedAt?.toISOString() ?? null,
      inheritedFromOrgId: p.inheritedFromOrgId,
      notes: p.notes,
      lowEvidence: isLowEvidence(p.sampleSize),
      evidence: p.evidence.map((e) => ({
        id: e.id,
        source: e.source,
        weight: e.weight,
        isNegative: e.isNegative,
        observedAt: e.observedAt.toISOString(),
        prospectId: e.prospect.id,
        prospectName: `${e.prospect.firstName} ${e.prospect.lastName}`,
        localPart: e.localPart,
      })),
    }));
    const maxCount = Math.max(1, ...patterns.map((x) => x.matchCount));
    return {
      domain: d,
      patterns: patterns.map((p) => ({
        ...p,
        barWidth: p.matchCount / maxCount,
      })),
    };
  });

  const verified =
    (statusCounts.VALID ?? 0) + (statusCounts.CONFIRMED ?? 0);
  const likely = statusCounts.LIKELY ?? 0;
  const invalid =
    (statusCounts.INVALID ?? 0) + (statusCounts.BOUNCED ?? 0);

  return {
    organization: {
      id: org.id,
      name: org.name,
      domain: org.domain,
      type: org.type,
      country: org.country,
      city: org.city,
      parent: org.parent,
      industry: org.industry,
      sizeRange: org.sizeRange,
      website: org.website,
      address: org.address,
      prospectCount: org._count.prospects,
      emailsKnown,
      prospectsWithoutEmail,
      verification: {
        verified,
        likely,
        invalid,
        verifiedPct: emailsKnown ? verified / emailsKnown : 0,
        likelyPct: emailsKnown ? likely / emailsKnown : 0,
      },
      genericEmails: (org.genericEmails as string[] | null) ?? [],
      notes: org.notes,
      lastAnalysis: lastRun
        ? {
            id: lastRun.id,
            startedAt: lastRun.startedAt.toISOString(),
            finishedAt: lastRun.finishedAt?.toISOString() ?? null,
            triggeredBy: lastRun.triggeredBy,
          }
        : null,
    },
    domains: org.orgDomains.map((d) => ({
      id: d.id,
      domain: d.domain,
      type: d.type,
      isPrimary: d.isPrimary,
      isCurrent: d.isCurrent,
      mxProvider: d.mxProvider,
      isCatchAll: d.isCatchAll,
      emailCount: d.emailCount,
      firstSeenAt: d.firstSeenAt?.toISOString() ?? null,
      lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
      _count: d._count,
      addedByImport: d.evidence.length > 0,
    })),
    domainSections,
    aliases: org.aliases,
    children: org.children.map((c) => ({
      id: c.id,
      name: c.name,
      domain: c.domain,
      prospectCount: c._count.prospects,
      topPattern: c.emailPatterns[0]?.pattern ?? null,
    })),
    analysisHistory: org.patternAnalysisRuns.map((r) => ({
      id: r.id,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
      samplesConsidered: r.samplesConsidered,
      samplesExcluded: r.samplesExcluded,
      resultSummary: r.resultSummary,
      triggeredBy: r.triggeredBy,
    })),
  };
}