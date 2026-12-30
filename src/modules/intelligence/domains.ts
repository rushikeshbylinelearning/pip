import { isFreeEmailDomain } from "@/modules/intelligence/free-domains";

const URL_SHORTENERS = new Set([
  "bit.ly",
  "t.co",
  "goo.gl",
  "tinyurl.com",
  "ow.ly",
  "buff.ly",
  "lnkd.in",
]);

const BLOCKED_ORG_DOMAINS = new Set(["linkedin.com", ...URL_SHORTENERS]);

export const DOMAIN_RECENCY_MONTHS = 24;

export type DomainEmailStats = {
  domain: string;
  emailCountRecent: number;
  emailCountTotal: number;
  lastSeenAt: Date | null;
};

export type DomainRowState = {
  domain: string;
  isPrimary: boolean;
  isCurrent: boolean;
  manualPrimary: boolean;
  type: string;
};

export function isBlockedOrganizationDomain(domain: string): boolean {
  const d = domain.trim().toLowerCase();
  if (!d || !d.includes(".")) return true;
  if (isFreeEmailDomain(d)) return true;
  if (BLOCKED_ORG_DOMAINS.has(d)) return true;
  for (const short of URL_SHORTENERS) {
    if (d === short || d.endsWith(`.${short}`)) return true;
  }
  return false;
}

/** Strip protocol/www/path from a website value; returns registrable host or null. */
export function parseWebsiteDomain(website: string | null | undefined): string | null {
  if (!website?.trim()) return null;
  let value = website.trim().toLowerCase();
  value = value.replace(/^https?:\/\//, "").replace(/^www\./, "");
  const slash = value.indexOf("/");
  if (slash !== -1) value = value.slice(0, slash);
  const q = value.indexOf("?");
  if (q !== -1) value = value.slice(0, q);
  value = value.replace(/\/+$/, "").trim();
  if (!value || !value.includes(".")) return null;
  if (isBlockedOrganizationDomain(value)) return null;
  return value;
}

export type MxProviderLabel =
  | "GOOGLE"
  | "MICROSOFT"
  | "ZOHO"
  | "MIMECAST"
  | "PROOFPOINT"
  | "OTHER";

export function detectMxProvider(mxHosts: string[]): MxProviderLabel {
  const joined = mxHosts.join(" ").toLowerCase();
  if (!joined) return "OTHER";
  if (joined.includes("google") || joined.includes("gmail")) return "GOOGLE";
  if (
    joined.includes("outlook") ||
    joined.includes("microsoft") ||
    joined.includes("office365") ||
    joined.includes("mail.protection.outlook")
  ) {
    return "MICROSOFT";
  }
  if (joined.includes("zoho")) return "ZOHO";
  if (joined.includes("mimecast")) return "MIMECAST";
  if (joined.includes("proofpoint") || joined.includes("pphosted")) {
    return "PROOFPOINT";
  }
  return "OTHER";
}

function monthsAgo(months: number, now = new Date()): Date {
  const d = new Date(now);
  d.setMonth(d.getMonth() - months);
  return d;
}

export function isDomainRecent(
  lastSeenAt: Date | null | undefined,
  now = new Date(),
): boolean {
  if (!lastSeenAt) return false;
  const cutoff = monthsAgo(DOMAIN_RECENCY_MONTHS, now);
  return lastSeenAt >= cutoff;
}

/** Pick primary among current domains; manualPrimary wins. */
export function recomputePrimaryDomain(input: {
  domains: DomainRowState[];
  stats: Map<string, DomainEmailStats>;
  websiteDomain: string | null;
  now?: Date;
}): { primaryDomain: string | null; legacyDomains: string[] } {
  const current = input.domains.filter((d) => d.isCurrent);
  if (!current.length) {
    return { primaryDomain: null, legacyDomains: [] };
  }

  const manual = current.find((d) => d.manualPrimary);
  if (manual) {
    const legacy = input.domains
      .filter((d) => d.domain !== manual.domain && shouldMarkLegacy(d, statsFor(input.stats, d.domain), input.stats, current))
      .map((d) => d.domain);
    return { primaryDomain: manual.domain, legacyDomains: legacy };
  }

  let best: DomainRowState | null = null;
  let bestRecent = -1;
  for (const d of current) {
    const st = statsFor(input.stats, d.domain);
    const recent = st?.emailCountRecent ?? 0;
    if (recent > bestRecent) {
      bestRecent = recent;
      best = d;
    } else if (recent === bestRecent && best) {
      const web = input.websiteDomain?.toLowerCase();
      if (web && d.domain === web && best.domain !== web) {
        best = d;
      }
    }
  }

  if (!best) best = current[0]!;

  const legacy = input.domains
    .filter(
      (d) =>
        d.domain !== best!.domain &&
        shouldMarkLegacy(d, statsFor(input.stats, d.domain), input.stats, current),
    )
    .map((d) => d.domain);

  return { primaryDomain: best.domain, legacyDomains: legacy };
}

function statsFor(
  map: Map<string, DomainEmailStats>,
  domain: string,
): DomainEmailStats | undefined {
  return map.get(domain.toLowerCase());
}

function shouldMarkLegacy(
  row: DomainRowState,
  st: DomainEmailStats | undefined,
  allStats: Map<string, DomainEmailStats>,
  currentRows: DomainRowState[],
): boolean {
  if (!row.isCurrent) return false;
  const hasRecentElsewhere = currentRows.some((other) => {
    if (other.domain === row.domain) return false;
    const ost = statsFor(allStats, other.domain);
    return isDomainRecent(ost?.lastSeenAt ?? null);
  });
  if (!hasRecentElsewhere) return false;
  return !isDomainRecent(st?.lastSeenAt ?? null);
}

export function classifyWebsiteOnlyDomain(
  websiteDomain: string | null,
  emailDomains: string[],
): boolean {
  if (!websiteDomain) return false;
  const web = websiteDomain.toLowerCase();
  return !emailDomains.some((d) => d.toLowerCase() === web);
}

/** Shared domain across orgs → duplicate candidate, never silent reassignment. */
export function shouldFlagSharedDomain(existingOrgId: string, targetOrgId: string): boolean {
  return existingOrgId !== targetOrgId;
}

export function orgPairKey(orgAId: string, orgBId: string): [string, string] {
  return orgAId < orgBId ? [orgAId, orgBId] : [orgBId, orgAId];
}