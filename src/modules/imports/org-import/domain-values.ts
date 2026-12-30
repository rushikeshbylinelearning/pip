import { extractDomain, normalizeEmail } from "@/lib/normalize";
import { isFreeEmailDomain } from "@/lib/free-email-domains";
import {
  isBlockedOrganizationDomain,
  parseWebsiteDomain,
} from "@/modules/intelligence/domains";
import { isRoleLocalPart } from "@/modules/intelligence/email-lists";

const HOST_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function cleanOrganizationDomain(raw: string): string | null {
  let d = raw.trim().toLowerCase();
  d = d.replace(/^@+/, "").replace(/\.+$/, "");
  if (!d || !d.includes(".")) return null;
  if (!HOST_RE.test(d)) return null;
  if (isBlockedOrganizationDomain(d)) return null;
  return d;
}

export function domainFromEmailValue(email: string): {
  domain: string | null;
  personalWebmail: boolean;
} {
  const normalized = normalizeEmail(email);
  const domain = extractDomain(normalized);
  if (!domain) return { domain: null, personalWebmail: false };
  if (isFreeEmailDomain(domain)) {
    return { domain: null, personalWebmail: true };
  }
  const cleaned = cleanOrganizationDomain(domain);
  return { domain: cleaned, personalWebmail: !cleaned && !isFreeEmailDomain(domain) };
}

export function parseDomainList(cell: string): string[] {
  const parts = cell.split(/[,;\s]+/).map((p) => p.trim()).filter(Boolean);
  const out = new Set<string>();
  for (const p of parts) {
    const fromEmail = p.includes("@") ? domainFromEmailValue(p).domain : null;
    const d = fromEmail ?? cleanOrganizationDomain(p);
    if (d) out.add(d);
  }
  return [...out];
}

export function classifyEmailForOrg(email: string): {
  kind: "role" | "personal" | "other";
} {
  const normalized = normalizeEmail(email);
  const local = normalized.split("@")[0] ?? "";
  if (isRoleLocalPart(local)) return { kind: "role" };
  if (/^[a-z]+([._][a-z]+)+$/.test(local) && local.length > 4) {
    return { kind: "personal" };
  }
  return { kind: "other" };
}

export function websiteDomain(value: string): string | null {
  return parseWebsiteDomain(value);
}