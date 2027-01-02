import { prisma } from "@/lib/db";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import {
  patternKeyForStored,
  type PatternTemplate,
} from "@/modules/intelligence/email-pattern-library";
import {
  aggregatePatternEvidence,
  assignPatternStatuses,
} from "@/modules/intelligence/pattern-learn";
import {
  buildEvidenceFromEmails,
  type EmailPatternEvidenceRow,
  type EmailRow,
} from "@/modules/intelligence/pattern-learn-run";
import type { DomainPatternForCandidates } from "@/modules/intelligence/candidate-patterns";
import {
  isLearnableEmail,
  isSubdomainOf,
  SUBDOMAIN_EVIDENCE_WEIGHT,
} from "@/modules/intelligence/learnable-email";
import type { EmailPatternStatus } from "@prisma/client";

export type HoldoutPatternResult = {
  patterns: DomainPatternForCandidates[];
  fromGroup: boolean;
  usedStale: boolean;
  conflicted: boolean;
};

const orgEmailCache = new Map<string, { at: number; rows: EmailRow[] }>();

export function clearHoldoutCache(): void {
  orgEmailCache.clear();
}

async function loadOrgEmails(organizationId: string): Promise<EmailRow[]> {
  const cached = orgEmailCache.get(organizationId);
  if (cached && Date.now() - cached.at < 120_000) return cached.rows;
  const emails = await prisma.prospectEmail.findMany({
    where: {
      OR: [{ status: { notIn: ["INVALID"] } }, { status: "BOUNCED", source: "GENERATED" }],
      prospect: { organizationId, deletedAt: null },
    },
    select: {
      id: true,
      email: true,
      source: true,
      status: true,
      provenance: true,
      createdAt: true,
      verifiedAt: true,
      prospectId: true,
      prospect: { select: { firstName: true, lastName: true } },
    },
  });
  const rows = emails.map((e) => ({
    id: e.id,
    email: e.email,
    source: e.source,
    status: e.status,
    provenance: e.provenance,
    createdAt: e.createdAt,
    verifiedAt: e.verifiedAt,
    prospectId: e.prospectId,
    firstName: e.prospect.firstName,
    lastName: e.prospect.lastName,
  }));
  orgEmailCache.set(organizationId, { at: Date.now(), rows });
  return rows;
}

function rowsForDomain(emails: EmailRow[], domain: string, excludeEmail?: string | null) {
  const parent = domain.toLowerCase();
  const skip = excludeEmail ? normalizeEmail(excludeEmail) : null;
  const exact: EmailRow[] = [];
  const sub: EmailRow[] = [];
  for (const e of emails) {
    if (skip && normalizeEmail(e.email) === skip) continue;
    if (e.status !== "BOUNCED" && !isLearnableEmail(e)) continue;
    const d = extractDomain(e.email);
    if (d === parent) exact.push(e);
    else if (d && isSubdomainOf(d, parent)) sub.push(e);
  }
  return { exact, sub };
}

export async function recomputeDomainPatterns(input: {
  organizationId: string;
  domain: string;
  excludeEmail?: string | null;
}): Promise<HoldoutPatternResult> {
  const domain = input.domain.toLowerCase();
  const orgDomain = await prisma.organizationDomain.findFirst({
    where: { organizationId: input.organizationId, domain },
  });
  const emails = await loadOrgEmails(input.organizationId);
  const { exact, sub } = rowsForDomain(emails, domain, input.excludeEmail);
  const exactBuilt = buildEvidenceFromEmails(exact, domain);
  const evidence: EmailPatternEvidenceRow[] = [...exactBuilt.evidence];
  for (const row of sub) {
    const child = extractDomain(row.email);
    if (!child) continue;
    const built = buildEvidenceFromEmails([row], child);
    for (const ev of built.evidence) {
      evidence.push({ ...ev, weight: ev.weight * SUBDOMAIN_EVIDENCE_WEIGHT });
    }
  }

  const aggregates = aggregatePatternEvidence(
    evidence.map(({ pattern, weight, observedAt, isNegative, hadDigits }) => ({
      pattern,
      weight,
      observedAt,
      isNegative,
      hadDigits,
    })),
  );
  const statusMap = assignPatternStatuses({
    aggregates,
    domainIsLegacy: orgDomain ? !orgDomain.isCurrent || orgDomain.type === "LEGACY" : false,
    evidence: evidence.map(({ pattern, weight, observedAt, isNegative, hadDigits }) => ({
      pattern,
      weight,
      observedAt,
      isNegative,
      hadDigits,
    })),
  });

  const mapped: DomainPatternForCandidates[] = aggregates.map((agg) => {
    const st = statusMap.get(agg.pattern);
    return {
      pattern: patternKeyForStored(agg.pattern) as PatternTemplate,
      status: (st?.status ?? "WEAK") as EmailPatternStatus,
      confidence: agg.finalConfidence,
      matchCount: agg.matchCount,
      sampleSize: agg.sampleSize,
      recentMatchCount: agg.recentMatchCount,
      recentSampleSize: agg.recentSampleSize,
      lastObservedAt: agg.lastObservedAt,
      inherited: false,
      confirmedCount: evidence.filter(
        (e) => e.pattern === agg.pattern && e.source === "CONFIRMED",
      ).length,
      whyDetail: `${agg.pattern}: ${agg.recentMatchCount} of ${agg.recentSampleSize} addresses at ${domain}`,
    };
  });
  mapped.sort((a, b) => b.confidence - a.confidence);

  let list = mapped.filter((r) => r.status !== "STALE");
  let usedStale = false;
  if (!list.length) {
    list = mapped;
    usedStale = list.some((r) => r.status === "STALE");
  }
  const conflicted = list.filter((r) => r.status === "CONFLICTED").length >= 2;
  if (conflicted) {
    list = list.filter((r) => r.status === "CONFLICTED").slice(0, 2);
  } else {
    list = list.filter((r) => r.status === "ACTIVE" || r.status === "WEAK");
  }
  if (!list.length) list = mapped.slice(0, 5);

  return { patterns: list, fromGroup: false, usedStale, conflicted };
}
