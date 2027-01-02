import { prisma } from "@/lib/db";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import { getPrimaryDomainForOrganization } from "@/modules/organizations/domain-service";
import { getDomainPatternsForCandidates } from "@/modules/intelligence/candidate-patterns";
import {
  generateLocalPart,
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
  session?: import("@/lib/auth").SessionUser;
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

export async function getGlobalPatternFrequencies(exclude?: {
  email: string;
  first: string;
  last: string;
} | null): Promise<Map<string, number>> {
  const { getCappedGlobalPatternFrequencies } = await import(
    "@/modules/intelligence/global-pattern-freq"
  );
  return getCappedGlobalPatternFrequencies({
    excludeEmail: exclude?.email ?? null,
  });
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
  excludeEmail?: string | null,
) {
  let domainPatterns: Awaited<
    ReturnType<typeof getDomainPatternsForCandidates>
  >["patterns"] = [];
  let fromGroup = false;
  let conflicted = false;
  let usedStale = false;

  if (organizationId && excludeEmail) {
    const { recomputeDomainPatterns } = await import(
      "@/modules/intelligence/holdout-patterns"
    );
    const resolved = await recomputeDomainPatterns({
      organizationId,
      domain,
      excludeEmail,
    });
    domainPatterns = resolved.patterns;
    fromGroup = resolved.fromGroup;
    conflicted = resolved.conflicted;
    usedStale = resolved.usedStale;
  } else if (organizationId) {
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

function candidateLabelFromPermutation(
  label: string,
): EmailCandidateLabel {
  if (label === "Most likely") return "LIKELY";
  if (label === "Probable") return "PROBABLE";
  if (label === "Seen at this domain" || label === "Common pattern") {
    return "POSSIBLE";
  }
  return "LOW";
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

  if (input.prospectId && input.session) {
    const { prospectIsVisible } = await import("@/modules/prospects/service");
    if (!(await prospectIsVisible(input.session, input.prospectId))) {
      return [];
    }
  }

  const {
    extractMiddleFromFirst,
    generateAllPermutations,
    rankPermutationsForProspect,
  } = await import("@/modules/intelligence/permutations");
  const split = extractMiddleFromFirst(input.first);
  const ranked = await rankPermutationsForProspect({
    prospectId: input.prospectId,
    organizationId: input.organizationId,
    domain,
    permutations: generateAllPermutations({
      first: split.first || input.first,
      middle: split.middle,
      last: input.last,
      domain,
    }),
    session: input.session,
    excludeEmail: options?.excludeEmail ?? null,
  });

  const predictions = ranked.filter(
    (row) => row.label !== "Already saved" && !row.rejected,
  );

  const orgDomain = input.organizationId
    ? await prisma.organizationDomain.findFirst({
        where: { organizationId: input.organizationId, domain },
      })
    : await prisma.organizationDomain.findUnique({ where: { domain } });

  const domainPatterns = input.organizationId
    ? (
        await (
          options?.excludeEmail
            ? (
                await import("@/modules/intelligence/holdout-patterns")
              ).recomputeDomainPatterns({
                organizationId: input.organizationId,
                domain,
                excludeEmail: options.excludeEmail,
              })
            : getDomainPatternsForCandidates({
                organizationId: input.organizationId,
                domain,
              })
        )
      ).patterns
    : [];
  const statsByPattern = new Map(
    domainPatterns.flatMap((p) => [
      [p.pattern, p],
      [patternKeyForStoredSafe(p.pattern), p],
    ]),
  );

  const scored: EmailCandidate[] = predictions.map((row) => {
    const orgRow =
      statsByPattern.get(row.patternKey) ?? statsByPattern.get(row.template);
    const label = candidateLabelFromPermutation(row.label);
    const generationMethod: EmailCandidateGenerationMethod = orgRow
      ? "PATTERN"
      : row.label === "Common pattern"
        ? "GLOBAL_FALLBACK"
        : "PATTERN";
    const scores: ScoreDimensions = {
      patternStrength: row.score / 100,
      domainConfidence: orgDomain ? 0.6 : 0.3,
      identityMatch: 0.5,
      evidenceQuality: orgRow ? Math.min(orgRow.sampleSize / 20, 1) : 0,
      aiAssessment: null,
      verificationResult: null,
    };
    return {
      email: row.email,
      pattern: row.patternKey as PatternTemplate,
      score: row.score,
      plausibility: row.score,
      label,
      breakdown: {
        patternScore: row.score / 100,
        evidenceScore: scores.evidenceQuality ?? 0,
        domainScore: scores.domainConfidence ?? 0,
      },
      scores,
      why: row.labelDetail ?? row.label,
      whyText: row.takenBy
        ? `Taken by ${row.takenBy}. ${row.labelDetail ?? row.label}`
        : (row.labelDetail ?? row.label),
      evidenceRefs: orgRow
        ? [
            {
              pattern: row.patternKey,
              matchCount: orgRow.matchCount,
              sampleSize: orgRow.sampleSize,
            },
          ]
        : [],
      generationMethod,
      patternConfidence: orgRow
        ? {
            matchCount: orgRow.matchCount,
            sampleSize: orgRow.sampleSize,
            status: orgRow.status,
          }
        : undefined,
      takenBy: row.takenBy ?? null,
    };
  });

  let enhancer = options?.enhancer ?? noopCandidateEnhancer;
  if (!options?.enhancer && !options?.skipAi) {
    const { aiCandidateEnhancer } = await import("@/modules/intelligence/ai/enhancer");
    enhancer = aiCandidateEnhancer;
  }
  const enhanced = await enhancer.enhance(scored, {
    ...input,
    domain,
    domainScore: orgDomain ? 0.6 : 0.3,
    domainPatterns: domainPatterns.map((p) => ({
      pattern: p.pattern,
      status: p.status,
      confidence: p.confidence,
      matchCount: p.matchCount,
      sampleSize: p.sampleSize,
    })),
  });

  if (options?.persist !== false && input.prospectId) {
    const patternIds = new Map(
      (
        await prisma.emailPattern.findMany({
          where: orgDomain
            ? { organizationDomainId: orgDomain.id }
            : { domain },
          select: { id: true, pattern: true },
        })
      ).map((p) => [p.pattern, p.id]),
    );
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
    return stored.map((row) => dtoFromRow(row));
  }

  return enhanced;
}

function patternKeyForStoredSafe(value: string): string {
  return value;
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
      patternId:
        ctx.patternIds.get(c.pattern) ??
        ctx.patternIds.get(
          (await import("@/modules/intelligence/email-pattern-library")).normalizeStoredPattern(
            c.pattern,
          ),
        ) ??
        null,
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
