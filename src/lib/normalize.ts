const ORG_SUFFIX_RE =
  /\b(inc|ltd|llc|pvt|private|limited|corp|corporation|co|school|academy|college|institute|group|holding|fz-llc|fze|fzco|wll|dmcc|pvt ltd)\b/gi;
const ORG_PUNCT_RE = /[^\p{L}\p{N}\s]/gu;
const ORG_THE_RE = /^the\s+/i;

const ORG_WORD_REPLACEMENTS: [RegExp, string][] = [
  [/\s*&\s*/g, " and "],
  [/\binternational\b/gi, "intl"],
  [/\buniversity\b/gi, "univ"],
];

export function normalizeName(value: string): string {
  const trimmed = value.trim();
  const withoutDiacritics = trimmed
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  return withoutDiacritics
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function extractDomain(email: string): string | null {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf("@");
  if (at <= 0 || at === normalized.length - 1) {
    return null;
  }
  return normalized.slice(at + 1);
}

export function normalizeLinkedin(value: string): string | null {
  const lowered = value.trim().toLowerCase();
  if (!lowered) {
    return null;
  }

  let path = lowered
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "");

  const query = path.indexOf("?");
  if (query !== -1) {
    path = path.slice(0, query);
  }

  path = path.replace(/\/+$/, "");

  const match = path.match(/^linkedin\.com\/in\/([^/]+)$/);
  if (!match) {
    return null;
  }

  return `linkedin.com/in/${match[1]}`;
}

export function normalizeOrgName(value: string): string {
  let s = value.trim().toLowerCase();
  s = s.replace(ORG_THE_RE, "");
  for (const [re, rep] of ORG_WORD_REPLACEMENTS) {
    s = s.replace(re, rep);
  }
  return s
    .replace(ORG_SUFFIX_RE, "")
    .replace(ORG_PUNCT_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}