import { prisma } from "@/lib/db";
import { normalizeEmail } from "@/lib/normalize";
import { getGlobalPatternFrequencies } from "@/modules/intelligence/candidates";
import { getDomainPatternsForCandidates } from "@/modules/intelligence/candidate-patterns";
import {
  EMAIL_PATTERNS,
  normalizeStoredPattern,
  patternKeyForStored,
  patternNeedsMiddle,
  type EmailPatternGroup,
} from "@/modules/intelligence/email-pattern-library";
import {
  compactLocalFragment,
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
  | "Most likely"
  | "Seen at this domain"
  | "Common pattern"
  | "Possible"
  | "Saved"
  | "Taken by other";

export type EmailPermutation = {
  email: string;
  patternKey: string;
  template: string;
  group: EmailPatternGroup;
  label: PermutationEvidenceLabel;
  labelDetail?: string;
  variant?: boolean;
  takenBy?: string | null;
  savedOnProspect?: boolean;
  rejected?: boolean;
  sortRank: number;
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
): Omit<EmailPermutation, "label" | "labelDetail" | "sortRank" | "takenBy" | "savedOnProspect">[] {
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
  const seen = new Map<string, Omit<EmailPermutation, "label" | "labelDetail" | "sortRank" | "takenBy" | "savedOnProspect">>();

  const lastVariants: { ln: string; variant?: boolean }[] = [
    { ln: normalizeNamePart(parts.last) },
  ];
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
      if (lv.variant && lv.ln !== tokens.ln) {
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
      });
    }
  }

  return [...seen.values()];
}

export async function rankPermutationsForProspect(input: {
  prospectId: string;
  organizationId?: string | null;
  domain: string;
  permutations: ReturnType<typeof generateAllPermutations>;
}): Promise<EmailPermutation[]> {
  const domain = input.domain.toLowerCase();
  const emails = input.permutations.map((p) => p.email);

  const [domainPatternRes, globalFreq, takenRows, savedEmails, rejected] =
    await Promise.all([
      input.organizationId
        ? getDomainPatternsForCandidates({
            organizationId: input.organizationId,
            domain,
          })
        : Promise.resolve({ patterns: [] as Awaited<ReturnType<typeof getDomainPatternsForCandidates>>["patterns"] }),
      getGlobalPatternFrequencies(),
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
      prisma.prospectEmail.findMany({
        where: { prospectId: input.prospectId },
        select: { normalizedEmail: true },
      }),
      prisma.emailCandidate.findMany({
        where: { prospectId: input.prospectId, status: "REJECTED" },
        select: { normalizedEmail: true },
      }),
    ]);

  const savedSet = new Set(savedEmails.map((e) => e.normalizedEmail));
  const rejectedSet = new Set(rejected.map((r) => r.normalizedEmail));
  const taken = new Map<string, string>();
  for (const row of takenRows) {
    if (row.prospectId === input.prospectId) continue;
    taken.set(
      row.normalizedEmail,
      `${row.prospect.firstName} ${row.prospect.lastName}`.trim(),
    );
  }

  const domainByTemplate = new Map<string, (typeof domainPatternRes.patterns)[0]>();
  for (const p of domainPatternRes.patterns) {
    const tpl = normalizeStoredPattern(p.pattern);
    domainByTemplate.set(tpl, p);
    domainByTemplate.set(p.pattern, p);
  }

  const topActive = domainPatternRes.patterns.find((p) => p.status === "ACTIVE");
  const topActiveTemplate = topActive
    ? normalizeStoredPattern(topActive.pattern)
    : null;

  const globalSorted = [...globalFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k]) => normalizeStoredPattern(k));
  const globalTop = new Set(globalSorted);

  const permOrder = new Map(EMAIL_PATTERNS.map((p, i) => [p.key, i]));

  const ranked: EmailPermutation[] = input.permutations.map((p) => {
      const isRejected = rejectedSet.has(p.email);
      const dom =
        domainByTemplate.get(p.template) ??
        domainByTemplate.get(patternKeyForStored(p.patternKey));
      let label: PermutationEvidenceLabel = "Possible";
      let labelDetail: string | undefined;
      let sortRank = 400 + (permOrder.get(p.patternKey) ?? 99);

      if (isRejected) {
        sortRank = 900;
      } else if (savedSet.has(p.email)) {
        label = "Saved";
        sortRank = 600;
      } else if (taken.has(p.email)) {
        label = "Taken by other";
        sortRank = 700;
      } else if (
        topActiveTemplate &&
        (normalizeStoredPattern(topActive!.pattern) === p.template ||
          patternKeyForStored(topActive!.pattern) === p.patternKey)
      ) {
        label = "Most likely";
        labelDetail = `used by ${topActive!.matchCount} of ${topActive!.sampleSize} known addresses`;
        sortRank = 100;
      } else if (dom && dom.matchCount > 0) {
        label = "Seen at this domain";
        labelDetail = `${dom.matchCount} of ${dom.sampleSize}`;
        sortRank = 200 - dom.confidence * 50;
      } else if (
        globalTop.has(p.template) ||
        globalTop.has(normalizeStoredPattern(p.patternKey))
      ) {
        label = "Common pattern";
        sortRank = 300;
      }

      return {
        ...p,
        label,
        labelDetail,
        sortRank,
        takenBy: taken.get(p.email) ?? null,
        savedOnProspect: savedSet.has(p.email),
        rejected: isRejected,
      };
    });

  ranked.sort((a, b) => a.sortRank - b.sortRank || a.email.localeCompare(b.email));
  return ranked;
}