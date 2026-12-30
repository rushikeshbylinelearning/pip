import { prisma } from "@/lib/db";
import {
  EMAIL_PATTERNS,
  LEGACY_PATTERN_KEY_TO_TEMPLATE,
  patternKeyForStored,
  type PatternTemplate,
} from "@/modules/intelligence/email-pattern-library";
import type { EmailPatternStatus } from "@prisma/client";

export type DomainPatternForCandidates = {
  pattern: PatternTemplate;
  status: EmailPatternStatus;
  confidence: number;
  matchCount: number;
  sampleSize: number;
  recentMatchCount: number;
  recentSampleSize: number;
  lastObservedAt: Date | null;
  inherited: boolean;
  confirmedCount: number;
  whyDetail: string;
};

const KNOWN = new Set<string>([
  ...EMAIL_PATTERNS.map((p) => p.key),
  ...EMAIL_PATTERNS.map((p) => p.template),
  ...Object.keys(LEGACY_PATTERN_KEY_TO_TEMPLATE),
]);

export async function getDomainPatternsForCandidates(input: {
  organizationId: string;
  domain: string;
}): Promise<{
  patterns: DomainPatternForCandidates[];
  fromGroup: boolean;
  usedStale: boolean;
  conflicted: boolean;
}> {
  const domain = input.domain.toLowerCase();
  let orgDomain = await prisma.organizationDomain.findFirst({
    where: { organizationId: input.organizationId, domain },
  });

  let fromGroup = false;

  const childSample = orgDomain
    ? (
        await prisma.emailPattern.aggregate({
          where: { organizationDomainId: orgDomain.id },
          _sum: { recentSampleSize: true },
        })
      )._sum.recentSampleSize ?? 0
    : 0;

  if (childSample < 3) {
    const org = await prisma.organization.findUnique({
      where: { id: input.organizationId },
      select: { parentId: true },
    });
    if (org?.parentId) {
      const parentDom = await prisma.organizationDomain.findFirst({
        where: { organizationId: org.parentId, domain },
      });
      if (parentDom) {
        const parentPatterns = await prisma.emailPattern.findMany({
          where: { organizationDomainId: parentDom.id },
          orderBy: { confidence: "desc" },
        });
        if (parentPatterns.some((p) => p.sampleSize >= 3)) {
          orgDomain = parentDom;
          fromGroup = true;
        }
      }
    }
  }

  const rows = orgDomain
    ? await prisma.emailPattern.findMany({
        where: { organizationDomainId: orgDomain.id },
        orderBy: { confidence: "desc" },
        include: {
          evidence: {
            where: { isNegative: false },
            select: { source: true },
          },
        },
      })
    : [];

  const viable = rows.filter((r) => KNOWN.has(r.pattern));
  let useStale = false;
  let list = viable.filter((r) => r.status !== "STALE");
  if (!list.length) {
    list = viable;
    useStale = list.some((r) => r.status === "STALE");
  }

  const conflicted = list.filter((r) => r.status === "CONFLICTED").length >= 2;
  if (conflicted) {
    list = list
      .filter((r) => r.status === "CONFLICTED")
      .slice(0, 2);
  } else {
    list = list.filter((r) => r.status === "ACTIVE" || r.status === "WEAK");
  }

  if (!list.length) {
    list = viable.slice(0, 5);
  }

  const mapped: DomainPatternForCandidates[] = [];
  for (const r of list) {
    const confirmedCount = r.evidence?.filter((e) => e.source === "CONFIRMED").length ?? 0;
    const latest = r.lastObservedAt
      ? r.lastObservedAt.toLocaleString("en-US", {
          month: "short",
          year: "numeric",
        })
      : "unknown";
    let whyDetail = `${r.pattern}: ${r.recentMatchCount} of ${r.recentSampleSize} addresses at ${domain} (latest ${latest})`;
    if (confirmedCount > 0) {
      whyDetail += `, incl. ${confirmedCount} confirmed by your team`;
    }
    if (fromGroup) whyDetail += " (from group)";
    if (useStale && r.status === "STALE") {
      whyDetail += " — based on outdated evidence";
    }
    if (conflicted) {
      whyDetail += " — conflicting evidence, verify before use";
    }

    mapped.push({
      pattern: patternKeyForStored(r.pattern) as PatternTemplate,
      status: r.status,
      confidence: r.confidence,
      matchCount: r.matchCount,
      sampleSize: r.sampleSize,
      recentMatchCount: r.recentMatchCount,
      recentSampleSize: r.recentSampleSize,
      lastObservedAt: r.lastObservedAt,
      inherited: Boolean(r.inheritedFromOrgId),
      confirmedCount,
      whyDetail,
    });
  }

  return {
    patterns: mapped,
    fromGroup,
    usedStale: useStale,
    conflicted,
  };
}