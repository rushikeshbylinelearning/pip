import { prisma } from "@/lib/db";
import { extractDomain } from "@/lib/normalize";
import { normalizeStoredPattern } from "@/modules/intelligence/email-pattern-library";
import {
  detectPattern,
  emailSampleWeight,
  parseEmailLocalPart,
  type PatternTemplate,
} from "@/modules/intelligence/patterns";
import { isFreeEmailDomain } from "@/modules/intelligence/free-domains";
import { isGenericMailbox } from "@/modules/intelligence/generic-mailboxes";
import {
  aggregatePatternEvidence,
  assignPatternStatuses,
  emptyExclusions,
  type PatternEvidenceInput,
} from "@/modules/intelligence/pattern-learn";
import type {
  PatternAnalysisTrigger,
  PatternEvidenceSource,
  ProspectEmailSource,
  ProspectEmailStatus,
} from "@prisma/client";

type EmailRow = {
  id: string;
  email: string;
  source: ProspectEmailSource;
  status: ProspectEmailStatus;
  createdAt: Date;
  verifiedAt: Date | null;
  prospectId: string;
  firstName: string;
  lastName: string;
};

function evidenceSourceForEmail(
  email: Pick<EmailRow, "source" | "status">,
  isNegative: boolean,
): PatternEvidenceSource {
  if (isNegative) return "BOUNCED_NEGATIVE";
  if (email.source === "CONFIRMED" || email.status === "CONFIRMED") return "CONFIRMED";
  if (email.status === "VALID") return "VERIFIED";
  return "IMPORTED";
}

function isNegativeBounce(email: Pick<EmailRow, "source" | "status">): boolean {
  return email.status === "BOUNCED";
}

function observedAt(email: EmailRow): Date {
  return email.verifiedAt ?? email.createdAt;
}

export type EmailPatternEvidenceRow = PatternEvidenceInput & {
  prospectEmailId: string;
  prospectId: string;
  localPart: string;
  source: PatternEvidenceSource;
};

export function buildEvidenceFromEmails(
  emails: EmailRow[],
  domain: string,
): {
  evidence: EmailPatternEvidenceRow[];
  perEmail: Map<string, PatternTemplate | null>;
  exclusions: ReturnType<typeof emptyExclusions>;
  considered: number;
} {
  const exclusions = emptyExclusions();
  const evidence: EmailPatternEvidenceRow[] = [];
  const perEmail = new Map<string, PatternTemplate | null>();
  let considered = 0;

  for (const e of emails) {
    perEmail.set(e.id, null);
    considered++;
    const negative = isNegativeBounce(e);

    if (
      !negative &&
      (e.status === "INVALID" || e.status === "DISPOSABLE")
    ) {
      exclusions.bounced++;
      continue;
    }

    if (e.firstName.trim().length < 2 || e.lastName.trim().length < 2) {
      exclusions.shortName++;
      continue;
    }

    const dom = extractDomain(e.email);
    if (!dom || dom !== domain.toLowerCase()) {
      exclusions.otherDomain++;
      continue;
    }
    if (isFreeEmailDomain(dom)) {
      exclusions.freeDomain++;
      continue;
    }

    const parsed = parseEmailLocalPart(e.email);
    if (!parsed) {
      exclusions.noPattern++;
      continue;
    }
    if (!negative && isGenericMailbox(parsed.digitsStripped)) {
      exclusions.genericMailbox++;
      continue;
    }

    const detected = detectPattern(
      parsed.digitsStripped,
      e.firstName,
      e.lastName,
    );
    const primaryKey = detected.patterns?.[0] ?? null;
    if (!primaryKey) {
      exclusions.noPattern++;
      continue;
    }

    const weight = negative
      ? -2
      : emailSampleWeight({ source: e.source, status: e.status });
    const at = observedAt(e);

    const src = evidenceSourceForEmail(e, negative);
    const primary = normalizeStoredPattern(primaryKey);
    evidence.push({
      pattern: primary,
      weight,
      observedAt: at,
      isNegative: negative,
      hadDigits: detected.hadTrailingDigits,
      prospectEmailId: e.id,
      prospectId: e.prospectId,
      localPart: parsed.digitsStripped,
      source: src,
    });
    if (!negative) perEmail.set(e.id, primaryKey);
  }

  return { evidence, perEmail, exclusions, considered };
}

export async function learnPatternsForOrganizationDomain(
  organizationId: string,
  organizationDomainId: string,
  domain: string,
  domainIsLegacy: boolean,
): Promise<{
  aggregates: ReturnType<typeof aggregatePatternEvidence>;
  exclusions: ReturnType<typeof emptyExclusions>;
}> {
  const emails = await prisma.prospectEmail.findMany({
    where: {
      OR: [
        { status: { notIn: ["INVALID"] } },
        { status: "BOUNCED", source: "GENERATED" },
      ],
      prospect: { organizationId, deletedAt: null },
    },
    select: {
      id: true,
      email: true,
      source: true,
      status: true,
      createdAt: true,
      verifiedAt: true,
      prospectId: true,
      prospect: { select: { firstName: true, lastName: true } },
    },
  });

  const rows: EmailRow[] = emails
    .filter((e) => extractDomain(e.email) === domain.toLowerCase())
    .map((e) => ({
      id: e.id,
      email: e.email,
      source: e.source,
      status: e.status,
      createdAt: e.createdAt,
      verifiedAt: e.verifiedAt,
      prospectId: e.prospectId,
      firstName: e.prospect.firstName,
      lastName: e.prospect.lastName,
    }));

  const { evidence, perEmail, exclusions, considered } = buildEvidenceFromEmails(
    rows,
    domain,
  );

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
    domainIsLegacy,
    evidence: evidence.map(({ pattern, weight, observedAt, isNegative, hadDigits }) => ({
      pattern,
      weight,
      observedAt,
      isNegative,
      hadDigits,
    })),
  });

  const now = new Date();
  const activePatterns = new Set(aggregates.map((a) => a.pattern));

  await prisma.$transaction(async (tx) => {
    const existing = await tx.emailPattern.findMany({
      where: { organizationDomainId },
      select: { id: true, pattern: true },
    });
    const existingByPattern = new Map(existing.map((p) => [p.pattern, p.id]));

    for (const agg of aggregates) {
      const st = statusMap.get(agg.pattern);
      const patternId = existingByPattern.get(agg.pattern);
      const data = {
        organizationId,
        organizationDomainId,
        domain,
        pattern: agg.pattern,
        status: st?.status ?? "WEAK",
        matchCount: agg.matchCount,
        sampleSize: agg.sampleSize,
        recentMatchCount: agg.recentMatchCount,
        recentSampleSize: agg.recentSampleSize,
        confidence: agg.finalConfidence,
        hasDigitsVariant: agg.hasDigitsVariant,
        firstObservedAt: agg.firstObservedAt,
        lastObservedAt: agg.lastObservedAt,
        lastComputedAt: now,
        inheritedFromOrgId: null,
        notes: st?.notes ?? null,
      };

      let pid: string;
      if (patternId) {
        await tx.emailPattern.update({ where: { id: patternId }, data });
        pid = patternId;
      } else {
        const created = await tx.emailPattern.create({ data });
        pid = created.id;
      }

      await tx.patternEvidence.deleteMany({ where: { patternId: pid } });
    }

    for (const agg of aggregates) {
      const row = await tx.emailPattern.findUnique({
        where: {
          organizationDomainId_pattern: {
            organizationDomainId,
            pattern: agg.pattern,
          },
        },
      });
      if (!row) continue;

      for (const evRow of evidence.filter((ev) => ev.pattern === agg.pattern)) {
        await tx.patternEvidence.create({
          data: {
            patternId: row.id,
            prospectEmailId: evRow.prospectEmailId,
            prospectId: evRow.prospectId,
            localPart: evRow.localPart,
            weight: evRow.weight,
            observedAt: evRow.observedAt,
            source: evRow.source,
            isNegative: evRow.isNegative,
          },
        });
      }
    }

    await tx.emailPattern.deleteMany({
      where: {
        organizationDomainId,
        pattern: { notIn: [...activePatterns] },
      },
    });

    for (const [emailId, pattern] of perEmail) {
      if (!pattern) continue;
      await tx.prospectEmail.updateMany({
        where: { id: emailId },
        data: { pattern },
      });
    }

    void considered;
  });

  return { aggregates, exclusions };
}

export async function inheritParentDomainPatterns(
  organizationId: string,
  organizationDomainId: string,
  domain: string,
  parentOrgId: string,
): Promise<boolean> {
  const parentDomain = await prisma.organizationDomain.findFirst({
    where: { organizationId: parentOrgId, domain },
  });
  if (!parentDomain) return false;

  const parentPatterns = await prisma.emailPattern.findMany({
    where: { organizationDomainId: parentDomain.id },
  });
  if (!parentPatterns.some((p) => p.recentSampleSize >= 3 || p.sampleSize >= 3)) {
    return false;
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.emailPattern.deleteMany({ where: { organizationDomainId } });
    for (const p of parentPatterns) {
      await tx.emailPattern.create({
        data: {
          organizationId,
          organizationDomainId,
          domain,
          pattern: p.pattern,
          status: p.status,
          matchCount: p.matchCount,
          sampleSize: p.sampleSize,
          recentMatchCount: p.recentMatchCount,
          recentSampleSize: p.recentSampleSize,
          confidence: p.confidence,
          hasDigitsVariant: p.hasDigitsVariant,
          firstObservedAt: p.firstObservedAt,
          lastObservedAt: p.lastObservedAt,
          lastComputedAt: now,
          inheritedFromOrgId: parentOrgId,
          notes: "Inherited from group",
        },
      });
    }
  });
  return true;
}

export async function learnPatternsForOrg(
  organizationId: string,
  triggeredBy: PatternAnalysisTrigger = "MANUAL",
): Promise<void> {
  const run = await prisma.patternAnalysisRun.create({
    data: {
      organizationId,
      triggeredBy,
      startedAt: new Date(),
    },
  });

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { parentId: true },
  });

  const domains = await prisma.organizationDomain.findMany({
    where: { organizationId },
    orderBy: [{ isPrimary: "desc" }, { domain: "asc" }],
  });

  const combinedExclusions = emptyExclusions();
  let totalConsidered = 0;
  const domainSummaries: Record<string, unknown>[] = [];

  for (const dom of domains) {
    const { aggregates, exclusions } = await learnPatternsForOrganizationDomain(
      organizationId,
      dom.id,
      dom.domain,
      !dom.isCurrent || dom.type === "LEGACY",
    );

    for (const k of Object.keys(exclusions) as (keyof typeof exclusions)[]) {
      combinedExclusions[k] += exclusions[k];
    }

    const totalRecent = aggregates.reduce((s, a) => s + a.recentSampleSize, 0);
  totalConsidered += aggregates.reduce((s, a) => s + a.sampleSize, 0);

    if (totalRecent < 3 && org?.parentId) {
      await inheritParentDomainPatterns(
        organizationId,
        dom.id,
        dom.domain,
        org.parentId,
      );
    }

    domainSummaries.push({
      domain: dom.domain,
      patterns: aggregates.map((a) => ({
        pattern: a.pattern,
        confidence: a.finalConfidence,
        sampleSize: a.sampleSize,
      })),
    });
  }

  await prisma.patternAnalysisRun.update({
    where: { id: run.id },
    data: {
      finishedAt: new Date(),
      samplesConsidered: totalConsidered,
      samplesExcluded: combinedExclusions,
      resultSummary: { domains: domainSummaries },
    },
  });
}