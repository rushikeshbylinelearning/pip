import { prisma } from "@/lib/db";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import {
  normalizeStoredPattern,
  patternKeyForStored,
} from "@/modules/intelligence/email-pattern-library";
import {
  GLOBAL_DOMAIN_WEIGHT_CAP,
} from "@/modules/intelligence/learnable-email";
import { isLearnableEmail } from "@/modules/intelligence/learnable-email";
import {
  detectPattern,
  parseEmailLocalPart,
} from "@/modules/intelligence/patterns";
import { isFreeEmailDomain } from "@/modules/intelligence/free-domains";
import { isGenericMailbox } from "@/modules/intelligence/generic-mailboxes";

export type GlobalFreqSlice = {
  industry?: string | null;
  country?: string | null;
  excludeEmail?: string | null;
};

type CacheEntry = { at: number; map: Map<string, number>; sample: number };

const cache = new Map<string, CacheEntry>();
const MIN_SLICE = 20;

function cacheKey(slice: GlobalFreqSlice): string {
  return [
    slice.industry?.trim().toLowerCase() ?? "",
    slice.country?.trim().toLowerCase() ?? "",
    slice.excludeEmail ? normalizeEmail(slice.excludeEmail) : "",
  ].join("|");
}

export function clearGlobalFreqCache(): void {
  cache.clear();
}

async function computeFrequencies(slice: GlobalFreqSlice): Promise<{
  map: Map<string, number>;
  sample: number;
}> {
  const emails = await prisma.prospectEmail.findMany({
    where: {
      prospect: { deletedAt: null, organizationId: { not: null } },
    },
    select: {
      email: true,
      source: true,
      status: true,
      provenance: true,
      prospect: {
        select: {
          firstName: true,
          lastName: true,
          country: true,
          organization: { select: { industry: true, country: true } },
        },
      },
    },
  });

  const skip = slice.excludeEmail ? normalizeEmail(slice.excludeEmail) : null;
  const wantIndustry = slice.industry?.trim().toLowerCase() || null;
  const wantCountry = slice.country?.trim().toLowerCase() || null;
  const byDomain = new Map<string, Map<string, number>>();

  for (const row of emails) {
    if (skip && normalizeEmail(row.email) === skip) continue;
    if (!isLearnableEmail(row)) continue;
    const domain = extractDomain(row.email);
    if (!domain || isFreeEmailDomain(domain)) continue;
    if (wantIndustry) {
      const industry = row.prospect.organization?.industry?.trim().toLowerCase();
      if (industry !== wantIndustry) continue;
    }
    if (wantCountry) {
      const country = (
        row.prospect.organization?.country ??
        row.prospect.country ??
        ""
      )
        .trim()
        .toLowerCase();
      if (country !== wantCountry) continue;
    }
    if (
      row.prospect.firstName.trim().length < 2 ||
      row.prospect.lastName.trim().length < 2
    ) {
      continue;
    }
    const parsed = parseEmailLocalPart(row.email);
    if (!parsed || isGenericMailbox(parsed.digitsStripped)) continue;
    const detected = detectPattern(
      parsed.digitsStripped,
      row.prospect.firstName,
      row.prospect.lastName,
    );
    const primary = detected.patterns?.[0];
    if (!primary) continue;
    const template = normalizeStoredPattern(primary);
    const domainCounts = byDomain.get(domain) ?? new Map<string, number>();
    domainCounts.set(template, (domainCounts.get(template) ?? 0) + 1);
    byDomain.set(domain, domainCounts);
  }

  const totals = new Map<string, number>();
  let sample = 0;
  for (const domainCounts of byDomain.values()) {
    for (const [template, count] of domainCounts) {
      const capped = Math.min(count, GLOBAL_DOMAIN_WEIGHT_CAP);
      totals.set(template, (totals.get(template) ?? 0) + capped);
      sample += capped;
    }
  }

  const denom = sample || 1;
  const map = new Map<string, number>();
  for (const [template, count] of totals) {
    map.set(template, count / denom);
    map.set(patternKeyForStored(template), count / denom);
  }
  return { map, sample };
}

export async function getCappedGlobalPatternFrequencies(
  slice: GlobalFreqSlice = {},
): Promise<Map<string, number>> {
  const industry = slice.industry?.trim() || null;
  const country = slice.country?.trim() || null;

  if (industry || country) {
    const sliced = await loadCached({ ...slice, industry, country });
    if (sliced.sample >= MIN_SLICE) return sliced.map;
  }
  const global = await loadCached({
    excludeEmail: slice.excludeEmail,
  });
  return global.map;
}

async function loadCached(slice: GlobalFreqSlice): Promise<CacheEntry> {
  const key = cacheKey(slice);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit;
  const computed = await computeFrequencies(slice);
  const entry = { at: Date.now(), ...computed };
  cache.set(key, entry);
  return entry;
}

export function globalFrequencyFor(
  freq: Map<string, number>,
  patternOrTemplate: string,
): number {
  return (
    freq.get(patternOrTemplate) ??
    freq.get(normalizeStoredPattern(patternOrTemplate)) ??
    freq.get(patternKeyForStored(patternOrTemplate)) ??
    0
  );
}
