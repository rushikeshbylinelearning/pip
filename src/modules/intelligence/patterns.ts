import { prisma } from "@/lib/db";
import { extractDomain, normalizeEmail, normalizeOrgName } from "@/lib/normalize";
import { activeOrganizationWhere } from "@/modules/organizations/active-org";
import { isFreeEmailDomain } from "@/modules/intelligence/free-domains";
import { isGenericMailbox } from "@/modules/intelligence/generic-mailboxes";
import {
  Prisma,
  ProspectEmailSource,
  ProspectEmailStatus,
} from "@prisma/client";

import {
  EMAIL_PATTERNS,
  normalizeStoredPattern,
  patternKeyForStored,
  patternNeedsMiddle,
  type PatternTemplate,
} from "@/modules/intelligence/email-pattern-library";
import {
  buildTokens,
  renderTemplate,
  type PermutationNameParts,
} from "@/modules/intelligence/permutations";

export {
  EMAIL_PATTERNS,
  LEGACY_PATTERN_KEY_TO_TEMPLATE,
  normalizeStoredPattern,
  patternKeyForStored,
  type PatternTemplate,
} from "@/modules/intelligence/email-pattern-library";

/** @deprecated use EMAIL_PATTERNS — keys for backward compatibility. */
export const PATTERN_TEMPLATES = EMAIL_PATTERNS.map((p) => p.key) as PatternTemplate[];

const DETECT_ORDER = [...EMAIL_PATTERNS].sort(
  (a, b) => b.template.length - a.template.length,
);

export type NameParts = { first: string; last: string };

export type ParseLocalPartResult = {
  local: string;
  plusTag: string | null;
  hadTrailingDigits: boolean;
  digitsStripped: string;
};

export type DetectPatternResult = {
  patterns: PatternTemplate[] | null;
  hadTrailingDigits: boolean;
  plusTag: string | null;
};

export type NameVariants = {
  first: string;
  last: string;
  lastHyphen: string;
  f: string;
  l: string;
};

export {
  stripDiacritics,
  compactLocalFragment,
  hyphenPreservingLast,
} from "@/modules/intelligence/name-local-parts";
import {
  compactLocalFragment,
  hyphenPreservingLast,
} from "@/modules/intelligence/name-local-parts";

export function buildNameVariants(firstName: string, lastName: string): NameVariants {
  const first = compactLocalFragment(firstName);
  const last = compactLocalFragment(lastName);
  const lastHyphen = hyphenPreservingLast(lastName);
  return {
    first,
    last,
    lastHyphen,
    f: first.slice(0, 1),
    l: last.slice(0, 1),
  };
}

export function parseEmailLocalPart(email: string): ParseLocalPartResult | null {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf("@");
  if (at <= 0) return null;
  let local = normalized.slice(0, at);

  let plusTag: string | null = null;
  const plus = local.indexOf("+");
  if (plus !== -1) {
    plusTag = local.slice(plus);
    local = local.slice(0, plus);
  }

  const digitMatch = local.match(/^(.*?)(\d+)$/);
  const hadTrailingDigits = Boolean(digitMatch);
  const digitsStripped = digitMatch ? digitMatch[1]! : local;

  return {
    local,
    plusTag,
    hadTrailingDigits,
    digitsStripped: digitsStripped.toLowerCase(),
  };
}

function defForPattern(pattern: string) {
  const key = patternKeyForStored(pattern);
  return EMAIL_PATTERNS.find((p) => p.key === key || p.template === normalizeStoredPattern(pattern));
}

export function generateLocalPart(
  pattern: PatternTemplate | string,
  names: NameParts,
  options?: { useHyphenatedLast?: boolean; middle?: string },
): string {
  const def = defForPattern(pattern);
  const template = def?.template ?? normalizeStoredPattern(String(pattern));
  const parts: PermutationNameParts = {
    first: names.first,
    last: options?.useHyphenatedLast
      ? hyphenPreservingLast(names.last).replace(/-/g, "") ===
        compactLocalFragment(names.last)
        ? hyphenPreservingLast(names.last)
        : names.last
      : names.last,
    middle: options?.middle,
  };
  const tokens = buildTokens(parts);
  if (options?.useHyphenatedLast) {
    tokens.ln = hyphenPreservingLast(names.last);
    tokens.li = tokens.ln[0] ?? "";
  }
  return renderTemplate(template, tokens) ?? "";
}

export function detectPattern(
  localPart: string,
  firstName: string,
  lastName: string,
  middleName?: string,
): DetectPatternResult {
  const raw = localPart.toLowerCase();
  let plusTag: string | null = null;
  let base = raw;
  const plus = base.indexOf("+");
  if (plus !== -1) {
    plusTag = base.slice(plus);
    base = base.slice(0, plus);
  }
  const digitMatch = base.match(/^(.*?)(\d+)$/);
  const hadTrailingDigits = Boolean(digitMatch);
  const probe = (digitMatch ? digitMatch[1]! : base).toLowerCase();

  const hasMiddle = Boolean(middleName?.trim());
  const tokens = buildTokens({
    first: firstName,
    last: lastName,
    middle: middleName,
  });
  const tokensHyphen = buildTokens({
    first: firstName,
    last: lastName,
    middle: middleName,
  });
  const hyphenLast = hyphenPreservingLast(lastName);
  if (hyphenLast.includes("-")) {
    tokensHyphen.ln = hyphenLast;
    tokensHyphen.li = hyphenLast[0] ?? "";
  }

  const matches: PatternTemplate[] = [];

  for (const def of DETECT_ORDER) {
    if (!hasMiddle && patternNeedsMiddle(def.template)) continue;
    const a = renderTemplate(def.template, tokens);
    const b = renderTemplate(def.template, tokensHyphen);
    if (probe === a || (b && probe === b)) {
      matches.push(def.key as PatternTemplate);
    }
  }

  return {
    patterns: matches.length ? matches : null,
    hadTrailingDigits,
    plusTag,
  };
}

export function emailSampleWeight(input: {
  source: ProspectEmailSource;
  status: ProspectEmailStatus;
}): number {
  let w = 1;
  if (
    input.source === ProspectEmailSource.CONFIRMED ||
    input.status === ProspectEmailStatus.CONFIRMED
  ) {
    w = 3;
  } else if (input.status === ProspectEmailStatus.VALID) w = 2;
  return w;
}

export function bayesianConfidence(
  matchCount: number,
  sampleSize: number,
): number {
  return (matchCount + 1) / (sampleSize + 3);
}

export function isLowEvidence(sampleSize: number): boolean {
  return sampleSize < 3;
}

export type LearnedPatternRow = {
  pattern: PatternTemplate;
  matchCount: number;
  sampleSize: number;
  confidence: number;
  lowEvidence: boolean;
};

export type PatternLearningSample = {
  emailId: string;
  email: string;
  firstName: string;
  lastName: string;
  source: ProspectEmailSource;
  status: ProspectEmailStatus;
};

export function tallyPatternsFromSamples(
  samples: PatternLearningSample[],
  orgDomain: string,
): { rows: LearnedPatternRow[]; sampleSize: number; perEmail: Map<string, PatternTemplate | null> } {
  const tallies = new Map<string, number>();
  for (const p of EMAIL_PATTERNS) tallies.set(p.template, 0);

  let sampleSize = 0;
  const perEmail = new Map<string, PatternTemplate | null>();

  for (const s of samples) {
    perEmail.set(s.emailId, null);
    if (s.firstName.trim().length < 2 || s.lastName.trim().length < 2) continue;

    const domain = extractDomain(s.email);
    if (!domain || domain !== orgDomain.toLowerCase()) continue;
    if (isFreeEmailDomain(domain)) continue;

    const parsed = parseEmailLocalPart(s.email);
    if (!parsed) continue;
    if (isGenericMailbox(parsed.digitsStripped)) continue;

    const detected = detectPattern(parsed.digitsStripped, s.firstName, s.lastName);
    const primaryKey = detected.patterns?.[0] ?? null;
    if (!primaryKey) continue;
    const template = normalizeStoredPattern(primaryKey);

    const w = emailSampleWeight({ source: s.source, status: s.status });
    sampleSize += w;
    tallies.set(template, (tallies.get(template) ?? 0) + w);
    perEmail.set(s.emailId, primaryKey);
  }

  const rows: LearnedPatternRow[] = EMAIL_PATTERNS.map((def) => {
    const matchCount = tallies.get(def.template) ?? 0;
    return {
      pattern: def.key as PatternTemplate,
      matchCount,
      sampleSize,
      confidence: bayesianConfidence(matchCount, sampleSize),
      lowEvidence: isLowEvidence(sampleSize),
    };
  }).filter((r) => r.matchCount > 0);

  return { rows, sampleSize, perEmail };
}

export { learnPatternsForOrg } from "@/modules/intelligence/pattern-learn-run";

export async function computeOrganizationPatterns(
  organizationId: string,
): Promise<void> {
  const { learnPatternsForOrg } = await import(
    "@/modules/intelligence/pattern-learn-run"
  );
  await learnPatternsForOrg(organizationId, "MANUAL");
}

export type GlobalPatternSummary = {
  orgsDominant: number;
  orgsMixed: number;
  orgsNoData: number;
  patternDistribution: { pattern: string; orgCount: number }[];
  dominantThreshold: { confidence: number; minSample: number };
  byStatus?: {
    ACTIVE: number;
    WEAK: number;
    STALE: number;
    CONFLICTED: number;
    noData: number;
  };
};

export async function summarizeOrgsByPatternStatus(): Promise<{
  ACTIVE: number;
  WEAK: number;
  STALE: number;
  CONFLICTED: number;
  noData: number;
}> {
  const orgs = await prisma.organization.findMany({
    where: { mergedIntoId: null },
    select: {
      id: true,
      emailPatterns: { select: { status: true, confidence: true } },
    },
  });

  const counts = { ACTIVE: 0, WEAK: 0, STALE: 0, CONFLICTED: 0, noData: 0 };
  for (const org of orgs) {
    if (!org.emailPatterns.length) {
      counts.noData++;
      continue;
    }
    const top = [...org.emailPatterns].sort(
      (a, b) => b.confidence - a.confidence,
    )[0]!;
    const st = top.status;
    if (st === "ACTIVE") counts.ACTIVE++;
    else if (st === "WEAK") counts.WEAK++;
    else if (st === "STALE") counts.STALE++;
    else if (st === "CONFLICTED") counts.CONFLICTED++;
    else counts.WEAK++;
  }
  return counts;
}

export async function summarizePatternLandscape(): Promise<GlobalPatternSummary> {
  const dominantMinConfidence = 0.6;
  const dominantMinSample = 3;

  const orgs = await prisma.organization.findMany({
    where: { domain: { not: null } },
    select: {
      id: true,
      emailPatterns: {
        select: {
          pattern: true,
          confidence: true,
          sampleSize: true,
          matchCount: true,
        },
      },
    },
  });

  let orgsDominant = 0;
  let orgsMixed = 0;
  let orgsNoData = 0;
  const dist = new Map<string, number>();

  for (const org of orgs) {
    const viable = org.emailPatterns.filter(
      (p) => p.sampleSize >= dominantMinSample && p.matchCount > 0,
    );
    if (!viable.length) {
      orgsNoData++;
      continue;
    }
    const sorted = [...viable].sort((a, b) => b.confidence - a.confidence);
    const top = sorted[0]!;
    const second = sorted[1];
    const isDominant =
      top.confidence >= dominantMinConfidence &&
      top.sampleSize >= dominantMinSample &&
      (!second || top.confidence - second.confidence >= 0.15);

    if (isDominant) {
      orgsDominant++;
      dist.set(top.pattern, (dist.get(top.pattern) ?? 0) + 1);
    } else {
      orgsMixed++;
    }
  }

  return {
    orgsDominant,
    orgsMixed,
    orgsNoData,
    patternDistribution: [...dist.entries()]
      .map(([pattern, orgCount]) => ({ pattern, orgCount }))
      .sort((a, b) => b.orgCount - a.orgCount),
    dominantThreshold: {
      confidence: dominantMinConfidence,
      minSample: dominantMinSample,
    },
  };
}

export async function listOrganizationsWithPatternStats(
  input: {
    q?: string;
    skip?: number;
    take?: number;
    catchAll?: boolean;
    importId?: string;
  },
  session?: import("@/lib/auth").SessionUser,
) {
  const take = input.take ?? 50;
  const skip = input.skip ?? 0;
  const q = input.q?.trim();

  const where: Prisma.OrganizationWhereInput = {
    ...activeOrganizationWhere,
  };
  if (input.catchAll) {
    where.orgDomains = { some: { isCatchAll: true } };
  }
  const andClauses: Prisma.OrganizationWhereInput[] = [];
  if (input.importId) {
    const importId = input.importId;
    andClauses.push({
      OR: [
        { importId },
        { aliases: { some: { importId } } },
        {
          orgDomains: {
            some: { evidence: { some: { importId, type: "IMPORT_COLUMN" } } },
          },
        },
      ],
    });
  }
  if (q) {
    const norm = normalizeOrgName(q);
    andClauses.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { domain: { contains: q, mode: "insensitive" } },
        { aliases: { some: { name: { contains: q, mode: "insensitive" } } } },
        {
          orgDomains: {
            some: { domain: { contains: q, mode: "insensitive" } },
          },
        },
        ...(norm ? [{ aliases: { some: { normalizedName: norm } } }] : []),
      ],
    });
  }
  if (session) {
    const access =
      session.access ??
      (await (await import("@/lib/access")).loadAccess(session.id));
    if (
      access &&
      !access.isAdmin &&
      access.visibility.mode === "CUSTOM"
    ) {
      if (access.visibility.organizationIds.length) {
        andClauses.push({ id: { in: access.visibility.organizationIds } });
      } else if (
        !access.visibility.campaignIds.length &&
        !access.visibility.countries.length
      ) {
        andClauses.push({ id: "00000000-0000-0000-0000-000000000000" });
      } else if (access.visibility.countries.length) {
        andClauses.push({ country: { in: access.visibility.countries } });
      }
    }
  }
  if (andClauses.length) {
    where.AND = andClauses;
  }

  const visibility = session
    ? await (await import("@/modules/prospects/service")).prospectVisibilityWhere(session)
    : {};
  const visibleProspectWhere = { deletedAt: null, ...visibility };

  const [total, rows] = await prisma.$transaction([
    prisma.organization.count({ where }),
    prisma.organization.findMany({
      where,
      orderBy: { name: "asc" },
      skip,
      take,
      select: {
        id: true,
        name: true,
        domain: true,
        type: true,
        parent: { select: { id: true, name: true } },
        _count: {
          select: {
            prospects: { where: visibleProspectWhere },
            orgDomains: true,
          },
        },
        orgDomains: {
          select: {
            domain: true,
            isPrimary: true,
            mxProvider: true,
            isCatchAll: true,
          },
        },
        patternAnalysisRuns: {
          orderBy: { startedAt: "desc" },
          take: 1,
          select: { startedAt: true },
        },
        emailPatterns: {
          orderBy: { confidence: "desc" },
        },
      },
    }),
  ]);

  const orgIds = rows.map((r) => r.id);
  const emailAgg =
    orgIds.length === 0
      ? []
      : await prisma.$queryRaw<{ organizationId: string; count: bigint }[]>`
        SELECT p."organizationId" AS "organizationId", COUNT(pe.id)::bigint AS count
        FROM "ProspectEmail" pe
        INNER JOIN "Prospect" p ON p.id = pe."prospectId"
        WHERE p."organizationId" IN (${Prisma.join(orgIds.map((id) => Prisma.sql`${id}::uuid`))})
          AND p."deletedAt" IS NULL
          AND pe.status NOT IN ('INVALID'::"ProspectEmailStatus", 'BOUNCED'::"ProspectEmailStatus")
          ${
            session
              ? await (
                  await import("@/modules/prospects/visibility")
                ).prospectVisibilitySql(session)
              : Prisma.sql``
          }
        GROUP BY p."organizationId"
      `;
  const emailsKnownByOrg = new Map(
    emailAgg.map((r) => [r.organizationId, Number(r.count)]),
  );

  const organizations = rows.map((o) => {
    const top = [...o.emailPatterns].sort((a, b) => b.confidence - a.confidence)[0];
    const primaryDomainRow =
      o.orgDomains.find((d) => d.isPrimary) ?? o.orgDomains[0];
    const verifiedOnOrg = emailsKnownByOrg.get(o.id) ?? 0;
    return {
      id: o.id,
      name: o.name,
      domain: o.domain,
      primaryDomain: primaryDomainRow?.domain ?? o.domain,
      domainCount: o._count.orgDomains,
      mxProvider: primaryDomainRow?.mxProvider ?? null,
      hasCatchAll: primaryDomainRow?.isCatchAll === true,
      type: o.type,
      groupName: o.parent?.name ?? null,
      prospectCount: o._count.prospects,
      emailsKnown: verifiedOnOrg,
      topPattern: top?.pattern ?? null,
      topPatternStatus: top?.status ?? null,
      confidence: top?.confidence ?? null,
      recentConfidence:
        top && top.recentSampleSize >= 3 ? top.confidence : top?.confidence ?? null,
      sampleSize: top?.sampleSize ?? null,
      lastAnalysisAt:
        o.patternAnalysisRuns[0]?.startedAt.toISOString() ??
        top?.lastComputedAt?.toISOString() ??
        null,
      lowEvidence: top ? isLowEvidence(top.sampleSize) : true,
    };
  });

  return { total, organizations };
}