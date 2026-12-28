import { normalizeName, normalizeOrgName } from "@/lib/normalize";

const HONORIFIC_RE =
  /^(dr|mr|mrs|ms|miss|prof|professor|eng|engineer|sheikh|sh|sir|madam|md)\.?\s+/i;

const NAME_VARIANT_GROUPS: string[][] = [
  ["mohammed", "muhammad", "mohamed", "mohamad", "muhamed"],
  ["abdul", "abdel", "abd al", "abdul"],
  ["ahmed", "ahmad"],
  ["ali", "aly"],
];

const ABD_PREFIX_RE = /^abd\s+(al|el)\s+/i;

export function stripHonorifics(name: string): string {
  let s = name.trim();
  for (let i = 0; i < 3; i++) {
    const next = s.replace(HONORIFIC_RE, "").trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

export function canonicalizeNameTokens(normalized: string): string {
  let s = stripHonorifics(normalized);
  s = s.replace(ABD_PREFIX_RE, "abdul ");
  const tokens = s.split(/\s+/).filter(Boolean);
  const out = tokens.map((t) => {
    for (const group of NAME_VARIANT_GROUPS) {
      if (group.includes(t)) return group[0];
    }
    return t;
  });
  return out.join(" ");
}

export function normalizeFullNameForDedup(first: string, last: string): string {
  const raw = `${first} ${last}`.trim();
  return canonicalizeNameTokens(normalizeName(raw));
}

export function computeDedupKey(
  normalizedFirst: string,
  normalizedLast: string,
): string | null {
  if (!normalizedFirst || !normalizedLast) return null;
  return normalizedLast.slice(0, 3) + normalizedFirst.slice(0, 1);
}

/** Dice coefficient on bigrams for unit tests / in-memory scoring. */
export function trigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const bigrams = (s: string) => {
    const set = new Set<string>();
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
    return set;
  };
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return (2 * inter) / (A.size + B.size);
}

export function similarNames(
  firstA: string,
  lastA: string,
  firstB: string,
  lastB: string,
): boolean {
  const fullA = normalizeFullNameForDedup(firstA, lastA);
  const fullB = normalizeFullNameForDedup(firstB, lastB);
  if (trigramSimilarity(fullA, fullB) >= 0.8) return true;
  return initialsMatch(firstA, lastA, firstB, lastB);
}

function initialsMatch(
  firstA: string,
  lastA: string,
  firstB: string,
  lastB: string,
): boolean {
  const la = normalizeName(lastA);
  const lb = normalizeName(lastB);
  if (la !== lb || !la) return false;
  const ia = normalizeName(firstA).replace(/[^a-z]/g, "");
  const ib = normalizeName(firstB).replace(/[^a-z]/g, "");
  if (!ia || !ib) return false;
  if (ia.length === 1 && ib.length > 1) return ib.startsWith(ia);
  if (ib.length === 1 && ia.length > 1) return ia.startsWith(ib);
  return false;
}

export function normalizeTitleForDedup(title: string | null | undefined): string {
  if (!title) return "";
  return normalizeName(title);
}

export function orgNamesSimilar(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const na = normalizeOrgName(a);
  const nb = normalizeOrgName(b);
  return trigramSimilarity(na, nb) >= 0.7;
}

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "yahoo.com",
  "hotmail.com",
  "outlook.com",
  "icloud.com",
  "live.com",
  "aol.com",
  "mail.com",
  "protonmail.com",
  "googlemail.com",
]);

export function isFreeEmailDomain(domain: string | null): boolean {
  if (!domain) return true;
  return FREE_EMAIL_DOMAINS.has(domain.toLowerCase());
}