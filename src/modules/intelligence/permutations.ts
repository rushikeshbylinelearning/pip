import { prisma } from "@/lib/db";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import { getDomainPatternsForCandidates } from "@/modules/intelligence/candidate-patterns";
import {
  EMAIL_PATTERNS,
  normalizeStoredPattern,
  patternKeyForStored,
  patternNeedsMiddle,
  type EmailPatternGroup,
} from "@/modules/intelligence/email-pattern-library";
import {
  getCappedGlobalPatternFrequencies,
  globalFrequencyFor,
} from "@/modules/intelligence/global-pattern-freq";
import {
  compactLocalFragment,
  hyphenPreservingLast,
  stripDiacritics,
} from "@/modules/intelligence/name-local-parts";

export type PermutationNameParts = {
  first: string;
  middle?: string;
  last: string;
};

export type NameTokenSet = {
  fn: string;
  fi: string;
  mn: string;
  mi: string;
  ln: string;
  li: string;
};

export type PermutationEvidenceLabel =
  | "Already saved"
  | "Most likely"
  | "Probable"
  | "Seen at this domain"
  | "Common pattern"
  | "Possible"
  | "Taken by other";

export type EmailPermutation = {
  email: string;
  patternKey: string;
  template: string;
  group: EmailPatternGroup;
  label: PermutationEvidenceLabel;
  labelDetail?: string;
  variant?: boolean;
  hyphenated?: boolean;
  takenBy?: string | null;
  savedOnProspect?: boolean;
  rejected?: boolean;
  sortRank: number;
  score: number;
};

export function normalizeNamePart(value: string): string {
  return compactLocalFragment(value);
}

export function extractMiddleFromFirst(first: string): {
  first: string;
  middle?: string;
} {
  const parts = first.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    return { first: normalizeNamePart(parts[0] ?? "") };
  }
  return {
    first: normalizeNamePart(parts[0]!),
    middle: normalizeNamePart(parts.slice(1).join(" ")),
  };
}

export function buildTokens(parts: PermutationNameParts): NameTokenSet {
  const fn = normalizeNamePart(parts.first);
  const ln = normalizeNamePart(parts.last);
  const mnRaw = parts.middle?.trim() ? normalizeNamePart(parts.middle) : "";
  const mn = mnRaw.replace(/\s+/g, "");
  const mi = mn ? mn[0]! : "";
  return {
    fn,
    fi: fn[0] ?? "",
    mn,
    mi,
    ln,
    li: ln[0] ?? "",
  };
}

export function renderTemplate(template: string, t: NameTokenSet): string | null {
  let out = template;
  const map: Record<string, string> = {
    fn: t.fn,
    fi: t.fi,
    mn: t.mn,
    mi: t.mi,
    ln: t.ln,
    li: t.li,
  };
  for (const [token, value] of Object.entries(map)) {
    if (template.includes(`{${token}}`) && !value) return null;
    out = out.split(`{${token}}`).join(value);
  }
  if (/[._-]{2,}/.test(out)) return null;
  if (/^[._-]|[._-]$/.test(out)) return null;
  if (!out || !/^[a-z0-9._-]+$/.test(out)) return null;
  return out;
}

export type GeneratePermutationsInput = {
  first: string;
  middle?: string;
  last: string;
  domain: string;
};

export function generateAllPermutations(
  input: GeneratePermutationsInput,
): Omit<
  EmailPermutation,
  "label" | "labelDetail" | "sortRank" | "takenBy" | "savedOnProspect" | "score"
>[] {
  const domain = input.domain.trim().toLowerCase();
  if (!domain) return [];

  const split = extractMiddleFromFirst(input.first);
  const parts: PermutationNameParts = {
    first: split.first || normalizeNamePart(input.first),
    middle: input.middle?.trim()
      ? normalizeNamePart(input.middle)
      : split.middle,
    last: input.last,
  };

  const hasMiddle = Boolean(parts.middle?.replace(/\s/g, ""));
  const seen = new Map<
    string,
    Omit<
      EmailPermutation,
      "label" | "labelDetail" | "sortRank" | "takenBy" | "savedOnProspect" | "score"
    >
  >();

  const compactLast = normalizeNamePart(parts.last);
  const hyphenLast = hyphenPreservingLast(parts.last);
  const lastVariants: { ln: string; variant?: boolean; hyphenated?: boolean }[] = [
    { ln: compactLast },
  ];
  if (hyphenLast.includes("-") && hyphenLast !== compactLast) {
    lastVariants.push({ ln: hyphenLast, hyphenated: true });
  }
  const hyphenParts = stripDiacritics(parts.last)
    .toLowerCase()
    .split("-")
    .map((p) => compactLocalFragment(p))
    .filter(Boolean);
  if (hyphenParts.length > 1) {
    for (const seg of hyphenParts) {
      lastVariants.push({ ln: seg, variant: true });
    }
  }

  for (const def of EMAIL_PATTERNS) {
    if (!hasMiddle && patternNeedsMiddle(def.template)) continue;
    for (const lv of lastVariants) {
      const tokens = buildTokens({ ...parts, last: lv.ln });
      if ((lv.variant || lv.hyphenated) && lv.ln !== tokens.ln) {
        tokens.ln = lv.ln;
        tokens.li = lv.ln[0] ?? "";
      }
      const local = renderTemplate(def.template, tokens);
      if (!local) continue;
      const email = normalizeEmail(`${local}@${domain}`);
      if (seen.has(email)) continue;
      seen.set(email, {
        email,
        patternKey: def.key,
        template: def.template,
        group: def.group,
        variant: lv.variant,
        hyphenated: lv.hyphenated,
      });
    }
  }

  return [...seen.values()];
}

export async function rankPermutationsForProspect(input: {
  prospectId?: string | null;
  organizationId?: string | null;
  domain: string;
  permutations: ReturnType<typeof generateAllPermutations>;
  session?: import("@/lib/auth").SessionUser;
  excludeEmail?: string | null;
}): Promise<EmailPermutation[]> {
  const domain = input.domain.toLowerCase();
  const emails = input.permutations.map((p) => p.email);
  const exclude = input.excludeEmail ? normalizeEmail(input.excludeEmail) : null;

  const orgMeta = input.organizationId
    ? await prisma.organization.findUnique({
        where: { id: input.organizationId },
        select: { industry: true, country: true },
      })
    : null;

  const domainPatternPromise = input.organizationId
    ? exclude
      ? import("@/modules/intelligence/holdout-patterns").then((m) =>
          m.recomputeDomainPatterns({
            organizationId: input.organizationId!,
            domain,
            excludeEmail: exclude,
          }),
        )
      : getDomainPatternsForCandidates({
          organizationId: input.organizationId,
          domain,
        })
    : Promise.resolve({
        patterns: [] as Awaited<
          ReturnType<typeof getDomainPatternsForCandidates>
        >["patterns"],
      });

  const [domainPatternRes, globalFreq, takenRows, savedEmails, rejected, domainLocals] =
    await Promise.all([
      domainPatternPromise,
      getCappedGlobalPatternFrequencies({
        industry: orgMeta?.industry,
        country: orgMeta?.country,
        excludeEmail: exclude,
      }),
      emails.length
        ? prisma.prospectEmail.findMany({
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
        : Promise.resolve([]),
      input.prospectId
        ? prisma.prospectEmail.findMany({
            where: { prospectId: input.prospectId },
            select: { normalizedEmail: true },
          })
        : Promise.resolve([]),
      input.prospectId
        ? prisma.emailCandidate.findMany({
            where: { prospectId: input.prospectId, status: "REJECTED" },
            select: { normalizedEmail: true },
          })
        : Promise.resolve([]),
      prisma.prospectEmail.findMany({
        where: {
          prospect: {
            deletedAt: null,
            organizationId: input.organizationId ?? undefined,
          },
        },
        select: { email: true, normalizedEmail: true },
        take: 200,
      }),
    ]);

  const hyphenVotes = { hyphen: 0, compact: 0 };
  for (const row of domainLocals) {
    if (exclude && row.normalizedEmail === exclude) continue;
    const d = extractDomain(row.email);
    if (d !== domain && !(d && d.endsWith(`.${domain}`))) continue;
    const local = row.email.split("@")[0] ?? "";
    if (local.includes("-")) hyphenVotes.hyphen += 1;
    else hyphenVotes.compact += 1;
  }
  const preferHyphen = hyphenVotes.hyphen > hyphenVotes.compact;

  const savedSet = new Set(savedEmails.map((e) => e.normalizedEmail));
  const rejectedSet = new Set(rejected.map((r) => r.normalizedEmail));
  const taken = new Map<string, string>();
  const { prospectIsVisible } = await import("@/modules/prospects/service");
  for (const row of takenRows) {
    if (input.prospectId && row.prospectId === input.prospectId) continue;
    const visible =
      input.session == null
        ? false
        : await prospectIsVisible(input.session, row.prospectId);
    taken.set(
      row.normalizedEmail,
      visible
        ? `${row.prospect.firstName} ${row.prospect.lastName}`.trim()
        : "another prospect",
    );
  }

  const domainByTemplate = new Map<string, (typeof domainPatternRes.patterns)[0]>();
  for (const p of domainPatternRes.patterns) {
    const tpl = normalizeStoredPattern(p.pattern);
    domainByTemplate.set(tpl, p);
    domainByTemplate.set(p.pattern, p);
  }

  const topDomain = domainPatternRes.patterns.find(
    (p) => p.matchCount > 0 && p.status !== "STALE",
  ) ?? domainPatternRes.patterns.find((p) => p.matchCount > 0);
  const topDomainTemplate = topDomain
    ? normalizeStoredPattern(topDomain.pattern)
    : null;
  const topSample = topDomain?.sampleSize ?? 0;
  const topIsStrong =
    Boolean(topDomain) &&
    topDomain!.status === "ACTIVE" &&
    topSample >= 3;

  const globalSorted = [...globalFreq.entries()]
    .filter(([k]) => k.includes("{") || true)
    .sort((a, b) => b[1] - a[1]);
  const globalTop = new Set(
    globalSorted
      .filter(([, freq]) => freq > 0)
      .slice(0, 8)
      .map(([k]) => normalizeStoredPattern(k)),
  );

  const permOrder = new Map(EMAIL_PATTERNS.map((p, i) => [p.key, i]));

  const ranked: EmailPermutation[] = input.permutations.map((p) => {
      const isRejected = rejectedSet.has(p.email);
      const alreadySaved = savedSet.has(p.email) && p.email !== exclude;
      const dom =
        domainByTemplate.get(p.template) ??
        domainByTemplate.get(patternKeyForStored(p.patternKey));
      const freq = globalFrequencyFor(globalFreq, p.template);
      let label: PermutationEvidenceLabel = "Possible";
      let labelDetail: string | undefined;
      let sortRank = 400 + (permOrder.get(p.patternKey) ?? 99) - freq * 20;
      let score = Math.round(freq * 40);

      if (p.hyphenated) {
        sortRank += preferHyphen ? -8 : 8;
      } else if (p.variant) {
        sortRank += preferHyphen ? 6 : 2;
      }

      if (isRejected) {
        sortRank = 900;
        score = 0;
      } else if (alreadySaved) {
        label = "Already saved";
        sortRank = 10;
        score = 100;
      } else if (taken.has(p.email)) {
        label = "Taken by other";
        sortRank = 700;
        score = 5;
      } else if (
        topDomainTemplate &&
        (normalizeStoredPattern(topDomain!.pattern) === p.template ||
          patternKeyForStored(topDomain!.pattern) === p.patternKey)
      ) {
        label = topIsStrong ? "Most likely" : "Probable";
        labelDetail = `used by ${topDomain!.matchCount} of ${topDomain!.sampleSize} known addresses`;
        sortRank = 100;
        score = topIsStrong
          ? Math.round(70 + topDomain!.confidence * 25)
          : Math.round(55 + topDomain!.confidence * 20);
      } else if (dom && dom.matchCount > 0) {
        label = "Seen at this domain";
        labelDetail = `${dom.matchCount} of ${dom.sampleSize}`;
        sortRank = 200 - dom.confidence * 50;
        score = Math.round(40 + dom.confidence * 30);
      } else if (
        globalTop.has(p.template) ||
        globalTop.has(normalizeStoredPattern(p.patternKey))
      ) {
        label = "Common pattern";
        labelDetail = `global frequency ${(freq * 100).toFixed(1)}%`;
        sortRank = 300 - freq * 80;
        score = Math.round(20 + freq * 50);
      }

      return {
        ...p,
        label,
        labelDetail,
        sortRank,
        score,
        takenBy: taken.get(p.email) ?? null,
        savedOnProspect: alreadySaved,
        rejected: isRejected,
      };
    });

  ranked.sort((a, b) => {
    const aSaved = a.label === "Already saved" ? 0 : 1;
    const bSaved = b.label === "Already saved" ? 0 : 1;
    return aSaved - bSaved || a.sortRank - b.sortRank || a.email.localeCompare(b.email);
  });
  return ranked;
}

export function predictionPermutations(
  ranked: EmailPermutation[],
): EmailPermutation[] {
  return ranked.filter((r) => r.label !== "Already saved");
}