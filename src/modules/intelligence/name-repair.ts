import { extractDomain } from "@/lib/normalize";
import { compactLocalFragment } from "@/modules/intelligence/name-local-parts";
import {
  detectPattern,
  parseEmailLocalPart,
} from "@/modules/intelligence/patterns";

const HONORIFIC = /^(dr|mr|mrs|ms|miss|prof)\.?$/i;
const HONORIFIC_PREFIX = /^(dr|mr|mrs|ms|miss|prof)\.?\s+/i;
const CREDENTIAL_SUFFIX = /,?\s+(ed\.?d\.?|ph\.?d\.?|jr\.?|sr\.?|ii|iii|iv)$/i;

export type NameRepair = {
  firstName: string;
  lastName: string;
  reason: string;
};

function cleanToken(value: string): string {
  return value.replace(/[.,]+$/g, "").trim();
}

function stripCredentials(last: string): string {
  return last.replace(CREDENTIAL_SUFFIX, "").trim();
}

function splitNameTokens(value: string): string[] {
  return value
    .replace(/\([^)]*\)/g, " ")
    .split(/\s+/)
    .map(cleanToken)
    .filter(Boolean);
}

function isInitial(token: string): boolean {
  return /^[a-z]\.?$/i.test(token);
}

function emailMatches(email: string, first: string, last: string): boolean {
  const parsed = parseEmailLocalPart(email);
  if (!parsed) return false;
  return Boolean(detectPattern(parsed.digitsStripped, first, last).patterns?.length);
}

function candidate(
  firstName: string,
  lastName: string,
  reason: string,
): NameRepair | null {
  const first = firstName.trim();
  const last = lastName.trim();
  if (first.length < 2 || last.length < 2) return null;
  return { firstName: first, lastName: last, reason };
}

export function proposeClearNameRepair(input: {
  firstName: string;
  lastName: string;
  email: string;
}): NameRepair | null {
  const first = input.firstName.trim();
  const last = input.lastName.trim();
  const email = input.email.trim();
  if (!email.includes("@")) return null;
  if (extractDomain(email) && /^(gmail|yahoo|hotmail|outlook)\./i.test(extractDomain(email)!)) {
    return null;
  }

  const proposals: NameRepair[] = [];

  if (first.includes("@")) {
    const local = first.split("@")[0] ?? "";
    const lastCompact = compactLocalFragment(last);
    if (lastCompact && local.toLowerCase().endsWith(lastCompact)) {
      const guessedFirst = local.slice(0, local.length - lastCompact.length);
      const repaired = candidate(guessedFirst, last, "first name stored as the email address");
      if (repaired) proposals.push(repaired);
    }
  }

  const workingFirst = first.replace(HONORIFIC_PREFIX, "").trim();
  const workingLast = stripCredentials(last);
  if (HONORIFIC.test(first) && splitNameTokens(workingLast).length >= 2) {
    const tokens = splitNameTokens(workingLast).filter((t) => !isInitial(t));
    if (tokens.length >= 2) {
      const repaired = candidate(
        tokens[0]!,
        tokens[tokens.length - 1]!,
        "honorific in first name, full name in last name",
      );
      if (repaired) proposals.push(repaired);
    }
  } else if (HONORIFIC.test(first)) {
    const repaired = candidate(workingFirst === first ? "" : workingFirst, workingLast, "honorific");
    if (repaired) proposals.push(repaired);
  } else if (HONORIFIC_PREFIX.test(first) && workingFirst.split(/\s+/).length === 1) {
    const repaired = candidate(workingFirst, workingLast, "honorific prefix");
    if (repaired) proposals.push(repaired);
  }

  const firstTokens = splitNameTokens(workingFirst);
  const lastTokens = splitNameTokens(workingLast);

  if (
    firstTokens.length >= 2 &&
    lastTokens.length === 1 &&
    compactLocalFragment(lastTokens[0]!) === compactLocalFragment(firstTokens[0]!)
  ) {
    const repaired = candidate(
      firstTokens[0]!,
      firstTokens[firstTokens.length - 1]!,
      "first and last swapped or duplicated",
    );
    if (repaired) proposals.push(repaired);
  }

  if (lastTokens.length >= 2 && lastTokens.some(isInitial)) {
    const surname = lastTokens.filter((t) => !isInitial(t)).join(" ");
    const repaired = candidate(workingFirst.replace(HONORIFIC_PREFIX, ""), surname, "middle initial in last name");
    if (repaired) proposals.push(repaired);
  }

  if (firstTokens.length >= 2 && isInitial(firstTokens[firstTokens.length - 1]!)) {
    const repaired = candidate(firstTokens[0]!, workingLast, "middle initial in first name");
    if (repaired) proposals.push(repaired);
  }

  const rawFirstTokens = first.replace(HONORIFIC_PREFIX, "").trim().split(/\s+/);
  if (rawFirstTokens.length >= 2 && /^[a-z]\.$/i.test(rawFirstTokens[0]!)) {
    const repaired = candidate(
      cleanToken(rawFirstTokens[rawFirstTokens.length - 1]!),
      workingLast,
      "leading initial in first name",
    );
    if (repaired) proposals.push(repaired);
  }

  if (/\([^)]+\)/.test(last) || /\([^)]+\)/.test(first)) {
    const surname = splitNameTokens(last).filter((t) => !isInitial(t)).join(" ");
    const given = splitNameTokens(first.replace(HONORIFIC_PREFIX, ""))[0] ?? workingFirst;
    const repaired = candidate(given, surname, "parenthetical nickname");
    if (repaired) proposals.push(repaired);
  }

  if (workingLast !== last && workingLast.length >= 2) {
    const repaired = candidate(
      workingFirst.replace(HONORIFIC_PREFIX, "") || first,
      workingLast,
      "credential suffix",
    );
    if (repaired) proposals.push(repaired);
  }

  if (
    lastTokens.length >= 2 &&
    !lastTokens.some(isInitial) &&
    firstTokens.length === 1 &&
    !HONORIFIC.test(first) &&
    !/^(van|von|de|da|del|di|la|le|st)\b/i.test(workingLast)
  ) {
    const repaired = candidate(first, lastTokens[lastTokens.length - 1]!, "compound last name, email uses final surname");
    if (repaired && emailMatches(email, repaired.firstName, repaired.lastName)) {
      proposals.push(repaired);
    }
  }

  const seen = new Set<string>();
  const structural = new Set([
    "honorific in first name, full name in last name",
    "honorific prefix",
    "first and last swapped or duplicated",
    "middle initial in last name",
    "middle initial in first name",
    "leading initial in first name",
    "parenthetical nickname",
    "credential suffix",
    "first name stored as the email address",
  ]);
  for (const proposal of proposals) {
    const key = `${proposal.firstName.toLowerCase()}|${proposal.lastName.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (proposal.firstName === first && proposal.lastName === last) continue;
    if (
      structural.has(proposal.reason) ||
      emailMatches(email, proposal.firstName, proposal.lastName)
    ) {
      return proposal;
    }
  }
  return null;
}
