import { prisma } from "@/lib/db";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import { getPrimaryDomainForOrganization } from "@/modules/organizations/domain-service";
import { getDomainPatternsForCandidates } from "@/modules/intelligence/candidate-patterns";
import {
  generateLocalPart,
  PATTERN_TEMPLATES,
  type PatternTemplate,
} from "@/modules/intelligence/patterns";
import { getScoringSettings } from "@/modules/intelligence/scoring-settings";
import {
  applyTakenCollision,
  computePlausibility,
  domainConfidenceScore,
  evidenceQualityScore,
  hasMiddleName,
  identityMatchScore,
  isNonLatinName,
  labelFromPlausibility,
  patternStrengthScore,
  type ScoreDimensions,
  verificationResultScore,
} from "@/modules/intelligence/scoring";
import type {
  EmailCandidateGenerationMethod,
  EmailCandidateLabel,
  EmailCandidateStatus,
  Prisma,
} from "@prisma/client";

export const FALLBACK_PATTERNS: PatternTemplate[] = [
  "first.last",
  "flast",
  "first",
  "firstlast",
  "f.last",
  "first_last",
];

export type CandidatePlausibilityLabel = EmailCandidateLabel;

export type ScoreBreakdown = {
  patternScore: number;
  evidenceScore: number;
  domainScore: number;
};

export type EmailCandidate = {
  id?: string;
  email: string;
  pattern: PatternTemplate;
  score: number;
  plausibility: number;
  label: CandidatePlausibilityLabel;
  breakdown: ScoreBreakdown;
  scores: ScoreDimensions;
  why: string;
  whyText: string;
  evidenceRefs: unknown[];
  generationMethod: EmailCandidateGenerationMethod;
  status?: EmailCandidateStatus;
  verificationStatus?: string | null;
  patternConfidence?: { matchCount: number; sampleSize: number; status?: string };
  takenBy?: string | null;
  aiNote?: string | null;
  aiInfluenced?: boolean;
};

export type GenerateCandidatesInput = {
  first: string;
  last: string;
  domain: string;
  organizationId?: string;
  prospectId?: string;
};

export function labelFromScore(score: number): CandidatePlausibilityLabel {
  return labelFromPlausibility(score);
}

export function computeEvidenceScore(sampleSize: number): number {
  return Math.min(sampleSize / 20, 1);
}

export function computeFinalScore(breakdown: ScoreBreakdown): number {
  return computePlausibility({
    patternStrength: breakdown.patternScore,
    domainConfidence: breakdown.domainScore,
    identityMatch: null,
    evidenceQuality: breakdown.evidenceScore,
    aiAssessment: null,
    verificationResult: null,
  });
}

export function buildWhyText(input: {
  pattern: PatternTemplate;
  domain: string;
  matchCount: number;
  sampleSize: number;
  orgKnown: boolean;
}): string {
  if (input.orgKnown && input.sampleSize > 0) {
    return `${input.pattern} used by ${input.matchCount} of ${input.sampleSize} known addresses at ${input.domain}`;
  }
  return `${input.pattern} is a common pattern globally for ${input.domain}`;
}

export type CandidateEnhancerContext = GenerateCandidatesInput & {
  organizationId?: string;
  domainScore: number;
  conflicted?: boolean;
  usedStale?: boolean;
  domainPatterns?: Array<{
    pattern: string;
    status: string;
    confidence: number;
    matchCount: number;
    sampleSize: number;
  }>;
  organizationName?: string | null;
  title?: string | null;
  location?: string | null;
  websiteHost?: string | null;
  domains?: Array<{
    domain: string;
    type: string;
    isCurrent: boolean;
    emailCount: number;
  }>;
  sampleLocalParts?: string[];
};

export interface CandidateEnhancer {
  enhance(
    candidates: EmailCandidate[],
    context: CandidateEnhancerContext,
  ): Promise<EmailCandidate[]>;
}

export const noopCandidateEnhancer: CandidateEnhancer = {
  async enhance(candidates) {
    return candidates;
  },
};

let globalFreqCache: { at: number; map: Map<string, number> } | null = null;

export async function getGlobalPatternFrequencies(): Promise<Map<string, number>> {
  if (globalFreqCache && Date.now() - globalFreqCache.at < 60_000) {
    return globalFreqCache.map;
  }

  const rows = await prisma.emailPattern.groupBy({
    by: ["pattern"],
    _sum: { matchCount: true },
  });
  const total = rows.reduce((sum, r) => sum + (r._sum.matchCount ?? 0), 0) || 1;
  const map = new Map<string, number>();
  for (const row of rows) {
    map.set(row.pattern, (row._sum.matchCount ?? 0) / total);
  }
  for (const p of FALLBACK_PATTERNS) {
    if (!map.has(p)) map.set(p, 0);
  }
  globalFreqCache = { at: Date.now(), map };
  return map;
}

export function dedupeAddresses(
  items: { email: string; pattern: PatternTemplate }[],
): { email: string; pattern: PatternTemplate }[] {
  const seen = new Set<string>();
  const out: { email: string; pattern: PatternTemplate }[] = [];
  for (const item of items) {
    const key = normalizeEmail(item.email);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ email: key, pattern: item.pattern });
  }
  return out;
}

async function resolvePatternList(
  organizationId: string | undefined,
  domain: string,
) {
  let domainPatterns: Awaited<
    ReturnType<typeof getDomainPatternsForCandidates>
  >["patterns"] = [];
  let fromGroup = false;
  let conflicted = false;
  let usedStale = false;

  if (organizationId) {
    const resolved = await getDomainPatternsForCandidates({
      organizationId,
      domain,
    });
    domainPatterns = resolved.patterns;
    fromGroup = resolved.fromGroup;
    conflicted = resolved.conflicted;
    usedStale = resolved.usedStale;
  }

  const patterns = domainPatterns.map((p) => p.pattern);
  const set = new Set(patterns);
  for (const p of FALLBACK_PATTERNS) {
    if (!set.has(p)) patterns.push(p);
  }
  return { patterns, domainPatterns, fromGroup, conflicted, usedStale };
}

function addressesForPatterns(
  input: GenerateCandidatesInput,
  patternList: PatternTemplate[],
): { email: string; pattern: PatternTemplate }[] {
  const domain = input.domain.trim().toLowerCase();
  const names = { first: input.first.trim(), last: input.last.trim() };
  const raw = patternList.map((pattern) => ({
    pattern,
    email: `${generateLocalPart(pattern, names)}@${domain}`,
  }));
  return dedupeAddresses(raw);
}

export async function generateCandidates(
  input: GenerateCandidatesInput,
  options?: {
    enhancer?: CandidateEnhancer;
    persist?: boolean;
    excludeEmail?: string;
    skipAi?: boolean;
  },
): Promise<EmailCandidate[]> {
  const domain = input.domain.trim().toLowerCase();
  if (!domain || !input.first.trim() || !input.last.trim()) {
    return [];
  }

  let enhancer = options?.enhancer ?? noopCandidateEnhancer;
  if (!options?.enhancer && !options?.skipAi) {
    const { aiCandidateEnhancer } = await import("@/modules/intelligence/ai/enhancer");
    enhancer = aiCandidateEnhancer;
  }
  const scoring = await getScoringSettings();
  const {
    patterns: patternList,
    domainPatterns,
    fromGroup,
    conflicted,
    usedStale,
  } = await resolvePatternList(input.organizationId, domain);
  let addresses = addressesForPatterns(input, patternList);

  const rejected = new Set<string>();
  if (input.prospectId) {
    const rejectedRows = await prisma.emailCandidate.findMany({
      where: { prospectId: input.prospectId, status: "REJECTED" },
      select: { normalizedEmail: true },
    });
    for (const r of rejectedRows) rejected.add(r.normalizedEmail);
    addresses = addresses.filter((a) => !rejected.has(normalizeEmail(a.email)));
  }

  const statsByPattern = new Map(domainPatterns.map((p) => [p.pattern, p]));
  const whyByPattern = new Map(domainPatterns.map((p) => [p.pattern, p.whyDetail]));
  const globalFreq = await getGlobalPatternFrequencies();
  const orgHasData = domainPatterns.some((p) => p.sampleSize > 0);

  const orgDomain = input.organizationId
    ? await prisma.organizationDomain.findFirst({
        where: { organizationId: input.organizationId, domain },
      })
    : await prisma.organizationDomain.findUnique({ where: { domain } });

  const domainScore01 = orgDomain
    ? domainConfidenceScore({
        isCurrent: orgDomain.isCurrent,
        type: orgDomain.type,
        hasMx: orgDomain.hasMx,
        hasEvidence: orgDomain.emailCount > 0 || (orgDomain.confidence ?? 0) > 0,
      })
    : 0.3;

  const first = input.first.trim();
  const last = input.last.trim();
  const middle = hasMiddleName(first);
  const nonLatin = isNonLatinName(first, last);

  let sameOrgInitialLastCount = 0;
  if (input.organizationId) {
    const fi = first[0]?.toLowerCase() ?? "";
    sameOrgInitialLastCount = await prisma.prospect.count({
      where: {
        organizationId: input.organizationId,
        deletedAt: null,
        id: input.prospectId ? { not: input.prospectId } : undefined,
        normalizedLast: last.toLowerCase(),
        normalizedFirst: { startsWith: fi },
      },
    });
  }

  const emails = addresses.map((a) => normalizeEmail(a.email));
  const takenRows = emails.length
    ? await prisma.prospectEmail.findMany({
        where: {
          normalizedEmail: { in: emails },
          prospect: { deletedAt: null },
        },
        select: {
          normalizedEmail: true,
          prospectId: true,
          prospect: { select: { firstName: true, lastName: true } },
        },
      })
    : [];
  const takenBy = new Map<string, { prospectId: string; name: string }>();
  for (const t of takenRows) {
    if (input.prospectId && t.prospectId === input.prospectId) continue;
    takenBy.set(t.normalizedEmail, {
      prospectId: t.prospectId,
      name: `${t.prospect.firstName} ${t.prospect.lastName}`.trim(),
    });
  }

  const verifications = emails.length
    ? await prisma.emailVerification.findMany({
        where: { email: { in: emails } },
        orderBy: { createdAt: "desc" },
        distinct: ["email"],
        select: { email: true, result: true },
      })
    : [];
  const verifyByEmail = new Map(verifications.map((v) => [v.email, v.result]));

  const patternIds = new Map(
    (
      await prisma.emailPattern.findMany({
        where: orgDomain
          ? { organizationDomainId: orgDomain.id }
          : { domain, pattern: { in: patternList } },
        select: { id: true, pattern: true },
      })
    ).map((p) => [p.pattern, p.id]),
  );

  const exclude = options?.excludeEmail
    ? normalizeEmail(options.excludeEmail)
    : null;

  const scored: EmailCandidate[] = addresses.map(({ email, pattern }) => {
    const orgRow = statsByPattern.get(pattern);
    let matchCount = orgRow?.matchCount ?? 0;
    let sampleSize = orgRow?.sampleSize ?? 0;
    let recentSample = orgRow?.recentSampleSize ?? 0;
    let recentMatch = orgRow?.recentMatchCount ?? 0;
    if (exclude && extractDomain(exclude) === domain) {
      sampleSize = Math.max(0, sampleSize - 1);
      recentSample = Math.max(0, recentSample - 1);
    }

    const patternScore = orgRow
      ? patternStrengthScore({
          recentConfidence: orgRow.confidence,
          status: conflicted ? "CONFLICTED" : usedStale ? "STALE" : orgRow.status,
        })
      : (globalFreq.get(pattern) ?? 0) * 0.5;

    const confirmedShare =
      orgRow && orgRow.sampleSize > 0
        ? orgRow.confirmedCount / orgRow.sampleSize
        : 0;
    const evidenceScore = evidenceQualityScore({
      sampleSize,
      recentSampleSize: recentSample,
      confirmedOrValidShare: confirmedShare,
    });

    const local = email.split("@")[0] ?? "";
    let identity = identityMatchScore({
      first,
      last,
      localPart: local,
      hasMiddleName: middle,
      nonLatin,
      sameOrgInitialLastCount,
      pattern,
    });

    const taken = takenBy.get(normalizeEmail(email));
    const verifyStatus = verifyByEmail.get(normalizeEmail(email)) ?? null;
    const scores: ScoreDimensions = {
      patternStrength: patternScore,
      domainConfidence: domainScore01,
      identityMatch: identity,
      evidenceQuality: evidenceScore,
      aiAssessment: null,
      verificationResult: verificationResultScore(verifyStatus),
    };
    let plausibility = computePlausibility(scores, scoring.weights);
    let label = labelFromPlausibility(
      plausibility,
      scoring.likelyThreshold,
      scoring.possibleThreshold,
    );
    if (taken) {
      const collided = applyTakenCollision(plausibility, scoring.possibleThreshold);
      label = collided.label;
      plausibility = collided.plausibility;
    }

    const customWhy = whyByPattern.get(pattern);
    let why =
      customWhy ??
      buildWhyText({
        pattern,
        domain,
        matchCount,
        sampleSize,
        orgKnown: orgHasData,
      }) + (fromGroup ? " (from group)" : "");
    if (taken) why = `Taken by ${taken.name}. ${why}`;

    const generationMethod: EmailCandidateGenerationMethod = fromGroup
      ? "GROUP_PATTERN"
      : orgRow
        ? "PATTERN"
        : "GLOBAL_FALLBACK";

    const breakdown: ScoreBreakdown = {
      patternScore,
      evidenceScore,
      domainScore: domainScore01,
    };

    return {
      email,
      pattern,
      score: plausibility,
      plausibility,
      label,
      breakdown,
      scores,
      why,
      whyText: why,
      evidenceRefs: orgRow
        ? [{ pattern, matchCount, sampleSize, recentMatch }]
        : [],
      generationMethod,
      verificationStatus: verifyStatus,
      patternConfidence: orgRow
        ? { matchCount, sampleSize, status: orgRow.status }
        : undefined,
      takenBy: taken?.name ?? null,
    };
  });

  scored.sort((a, b) => b.plausibility - a.plausibility || a.email.localeCompare(b.email));

  const extraCtx =
    options?.skipAi && options?.enhancer == null
      ? {
          organizationName: null as string | null,
          title: null as string | null,
          location: null as string | null,
          websiteHost: null as string | null,
          domains: [] as CandidateEnhancerContext["domains"],
        }
      : await loadEnhancerContext(input, domain, orgDomain?.organizationId);
  const sampleLocalParts =
    !options?.skipAi &&
    (conflicted || domainPatterns.some((p) => p.status === "WEAK" || p.status === "CONFLICTED"))
      ? await loadSampleLocalParts(orgDomain?.id ?? null)
      : [];

  const enhanced = await enhancer.enhance(scored, {
    ...input,
    domain,
    domainScore: domainScore01,
    conflicted,
    usedStale,
    domainPatterns: domainPatterns.map((p) => ({
      pattern: p.pattern,
      status: p.status,
      confidence: p.confidence,
      matchCount: p.matchCount,
      sampleSize: p.sampleSize,
    })),
    sampleLocalParts,
    ...extraCtx,
  });

  if (options?.persist !== false && input.prospectId) {
    await persistCandidates(input.prospectId, enhanced, {
      organizationId: input.organizationId ?? orgDomain?.organizationId ?? null,
      organizationDomainId: orgDomain?.id ?? null,
      patternIds,
    });
    const stored = await prisma.emailCandidate.findMany({
      where: { prospectId: input.prospectId, status: { not: "REJECTED" } },
      orderBy: { plausibility: "desc" },
      include: {
        pattern: {
          select: { pattern: true, matchCount: true, sampleSize: true, status: true },
        },
      },
    });
    // aiNote / aiInfluenced come from the row itself
    return stored.map((row) => dtoFromRow(row));
  }

  return enhanced;
}

function dtoFromRow(row: {
  id: string;
  email: string;
  plausibility: number;
  label: EmailCandidateLabel;
  whyText: string;
  scores: Prisma.JsonValue;
  evidenceRefs: Prisma.JsonValue;
  generationMethod: EmailCandidateGenerationMethod;
  status: EmailCandidateStatus;
  aiNote?: string | null;
  aiInfluenced?: boolean;
  pattern?: {
    pattern?: string;
    matchCount?: number;
    sampleSize?: number;
    status?: string;
  } | null;
}): EmailCandidate {
  const scores = (row.scores ?? {}) as ScoreDimensions;
  const pattern = (row.pattern?.pattern ?? "first.last") as PatternTemplate;
  return {
    id: row.id,
    email: row.email,
    pattern,
    score: row.plausibility,
    plausibility: row.plausibility,
    label: row.label,
    breakdown: {
      patternScore: scores.patternStrength ?? 0,
      evidenceScore: scores.evidenceQuality ?? 0,
      domainScore: scores.domainConfidence ?? 0,
    },
    scores,
    why: row.whyText,
    whyText: row.whyText,
    evidenceRefs: Array.isArray(row.evidenceRefs) ? row.evidenceRefs : [],
    generationMethod: row.generationMethod,
    status: row.status,
    aiNote: row.aiNote ?? null,
    aiInfluenced: row.aiInfluenced ?? false,
    patternConfidence: row.pattern
      ? {
          matchCount: row.pattern.matchCount ?? 0,
          sampleSize: row.pattern.sampleSize ?? 0,
          status: row.pattern.status,
        }
      : undefined,
    takenBy: row.whyText.startsWith("Taken by ")
      ? row.whyText.slice("Taken by ".length).split(".")[0] ?? null
      : null,
  };
}

async function persistCandidates(
  prospectId: string,
  candidates: EmailCandidate[],
  ctx: {
    organizationId: string | null;
    organizationDomainId: string | null;
    patternIds: Map<string, string>;
  },
) {
  for (const c of candidates) {
    const normalized = normalizeEmail(c.email);
    const existing = await prisma.emailCandidate.findUnique({
      where: {
        prospectId_normalizedEmail: { prospectId, normalizedEmail: normalized },
      },
    });
    if (existing?.status === "REJECTED" || existing?.status === "PROMOTED") {
      continue;
    }
    const data = {
      organizationId: ctx.organizationId,
      organizationDomainId: ctx.organizationDomainId,
      email: c.email,
      patternId: ctx.patternIds.get(c.pattern) ?? null,
      generationMethod: c.generationMethod,
      scores: c.scores as unknown as Prisma.InputJsonValue,
      plausibility: c.plausibility,
      label: c.label,
      whyText: c.whyText,
      evidenceRefs: c.evidenceRefs as Prisma.InputJsonValue,
      status: existing?.status === "SELECTED" ? existing.status : ("PROPOSED" as const),
      aiNote: c.aiNote ?? null,
      aiInfluenced: c.aiInfluenced ?? false,
    };
    await prisma.emailCandidate.upsert({
      where: {
        prospectId_normalizedEmail: { prospectId, normalizedEmail: normalized },
      },
      create: {
        prospectId,
        normalizedEmail: normalized,
        ...data,
      },
      update: data,
    });
  }
}

async function loadEnhancerContext(
  input: GenerateCandidatesInput,
  domain: string,
  organizationId: string | null | undefined,
): Promise<Pick<
  CandidateEnhancerContext,
  "organizationName" | "title" | "location" | "websiteHost" | "domains"
>> {
  let title: string | null = null;
  let location: string | null = null;
  if (input.prospectId) {
    const p = await prisma.prospect.findUnique({
      where: { id: input.prospectId },
      select: { title: true, location: true, city: true, country: true },
    });
    title = p?.title ?? null;
    location = p?.location ?? p?.city ?? p?.country ?? null;
  }
  if (!organizationId) {
    return { organizationName: null, title, location, websiteHost: null, domains: [] };
  }
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      name: true,
      website: true,
      orgDomains: {
        select: { domain: true, type: true, isCurrent: true, emailCount: true },
      },
    },
  });
  let websiteHost: string | null = null;
  if (org?.website) {
    try {
      const u = new URL(org.website.includes("://") ? org.website : `https://${org.website}`);
      websiteHost = u.hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      websiteHost = org.website.replace(/^www\./, "").toLowerCase();
    }
  }
  void domain;
  return {
    organizationName: org?.name ?? null,
    title,
    location,
    websiteHost,
    domains: (org?.orgDomains ?? []).map((d) => ({
      domain: d.domain,
      type: d.type,
      isCurrent: d.isCurrent,
      emailCount: d.emailCount,
    })),
  };
}

async function loadSampleLocalParts(organizationDomainId: string | null): Promise<string[]> {
  if (!organizationDomainId) return [];
  const rows = await prisma.patternEvidence.findMany({
    where: { pattern: { organizationDomainId } },
    select: { localPart: true },
    take: 10,
    orderBy: { observedAt: "desc" },
  });
  return rows.map((r) => r.localPart).filter(Boolean);
}

export function plausibilityToEmailStatus(
  score: number,
): "LIKELY" | "UNVERIFIED" {
  return score >= 70 ? "LIKELY" : "UNVERIFIED";
}

export async function saveGeneratedCandidateToProspect(input: {
  prospectId: string;
  email: string;
  pattern: string;
  score: number;
  candidateId?: string;
}): Promise<{ ok: true; emailId: string } | { ok: false; error: string }> {
  const { promoteCandidateByEmail } = await import(
    "@/modules/intelligence/candidate-actions"
  );
  return promoteCandidateByEmail(input);
}

export async function generateEmailCandidates(
  prospectId: string,
): Promise<string[]> {
  const prospect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    include: { organization: true },
  });
  if (!prospect) return [];
  const domain = prospect.organizationId
    ? await getPrimaryDomainForOrganization(prospect.organizationId)
    : prospect.organization?.domain;
  if (!domain) return [];
  const candidates = await generateCandidates({
    first: prospect.firstName,
    last: prospect.lastName,
    domain,
    organizationId: prospect.organizationId ?? undefined,
    prospectId,
  });
  return candidates.map((c) => c.email);
}
