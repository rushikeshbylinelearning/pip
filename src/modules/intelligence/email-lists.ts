import disposableJson from "@/modules/intelligence/data/disposable-domains.json";
import webmailJson from "@/modules/intelligence/data/webmail-domains.json";
import roleJson from "@/modules/intelligence/data/role-accounts.json";

const DISPOSABLE = new Set(
  (disposableJson as string[]).map((d) => d.toLowerCase()),
);
const WEBMAIL = new Set((webmailJson as string[]).map((d) => d.toLowerCase()));
const ROLE = new Set((roleJson as string[]).map((s) => s.toLowerCase()));

export function isDisposableDomain(domain: string): boolean {
  return DISPOSABLE.has(domain.trim().toLowerCase());
}

export function isWebmailDomain(domain: string): boolean {
  return WEBMAIL.has(domain.trim().toLowerCase());
}

export function isRoleLocalPart(localPart: string): boolean {
  const local = localPart.trim().toLowerCase();
  const beforePlus = local.split("+")[0] ?? local;
  return ROLE.has(beforePlus);
}

const VOWELS = /[aeiouy]/i;
const CONSONANT_RUN = /[bcdfghjklmnpqrstvwxz]{6,}/i;
const DIGIT_HEAVY = /(?:\d.*){5,}/;

export function isGibberishLocalPart(localPart: string): boolean {
  const local = localPart.split("+")[0] ?? localPart;
  if (local.length < 6) return false;
  if (local.includes(".")) return false;
  if (!VOWELS.test(local) && local.length >= 6) return true;
  if (CONSONANT_RUN.test(local)) return true;
  if (DIGIT_HEAVY.test(local) && local.length >= 8) return true;
  return false;
}
