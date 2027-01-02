import { promises as dnsPromises } from "node:dns";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import { prisma } from "@/lib/db";
import {
  isDisposableDomain,
  isGibberishLocalPart,
  isRoleLocalPart,
  isWebmailDomain,
} from "@/modules/intelligence/email-lists";
import {
  getCachedDomain,
  upsertDomainCache,
} from "@/modules/intelligence/domain-cache";
import type { ProspectEmailStatus } from "@prisma/client";
import type { VerificationSubChecks } from "@/modules/intelligence/verification-types";

const LOCAL_MAX = 64;
const DOMAIN_MAX = 253;
const TOTAL_MAX = 254;

const SYNTAX_RE =
  /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export type VerifyStageResults = {
  syntax: { ok: boolean; reason?: string };
  domainResolves: { ok: boolean; reason?: string };
  mx: { ok: boolean; hosts?: string[]; reason?: string };
  disposable: { ok: boolean; flagged?: boolean };
  webmail: { flagged: boolean };
  role: { flagged: boolean };
  gibberish: { flagged: boolean };
  catchAll: { flagged: boolean; reason?: string };
  unknown: { flagged: boolean; reason?: string };
};

export type VerifyEmailResult = {
  status: ProspectEmailStatus;
  stages: VerifyStageResults;
  subChecks: VerificationSubChecks;
  checkedAt: string;
  domain: string;
};

let dnsConcurrency = 6;
const dnsWaiters: (() => void)[] = [];
let dnsInFlight = 0;
const DNS_LOOKUP_TIMEOUT_MS = 4000;

function dnsTimeout<T>(fallback: T): Promise<T> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(fallback), DNS_LOOKUP_TIMEOUT_MS);
  });
}

function isTransientDnsError(code: string | undefined): boolean {
  return (
    code === "ETIMEOUT" ||
    code === "ESERVFAIL" ||
    code === "EAI_AGAIN" ||
    code === "EREFUSED"
  );
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withDnsSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (dnsInFlight >= dnsConcurrency) {
    await new Promise<void>((resolve) => dnsWaiters.push(resolve));
  }
  dnsInFlight += 1;
  try {
    return await fn();
  } finally {
    dnsInFlight -= 1;
    const next = dnsWaiters.shift();
    if (next) next();
  }
}

export function setDnsConcurrencyLimit(limit: number): void {
  dnsConcurrency = Math.max(1, limit);
}

function validateSyntax(email: string): { ok: boolean; reason?: string } {
  const normalized = normalizeEmail(email);
  if (normalized.length > TOTAL_MAX) {
    return { ok: false, reason: "Address too long" };
  }
  const at = normalized.lastIndexOf("@");
  if (at <= 0) return { ok: false, reason: "Missing @" };
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  if (local.length > LOCAL_MAX || domain.length > DOMAIN_MAX) {
    return { ok: false, reason: "Local or domain part too long" };
  }
  if (!SYNTAX_RE.test(normalized)) {
    return { ok: false, reason: "Invalid format" };
  }
  return { ok: true };
}

async function resolveDomainHosts(
  domain: string,
): Promise<{ resolves: boolean; reason?: string; timedOut?: boolean }> {
  return withDnsSlot(async () => {
    const lookup = (async () => {
      try {
        await dnsPromises.resolveAny(domain);
        return { resolves: true };
      } catch (err) {
        try {
          await dnsPromises.resolve4(domain);
          return { resolves: true };
        } catch (err2) {
          const msg = err2 instanceof Error ? err2.message : String(err2);
          const timedOut =
            /timeout|ETIMEOUT|ENOTFOUND/i.test(msg) &&
            (err as NodeJS.ErrnoException)?.code === "ETIMEOUT";
          const code = (err2 as NodeJS.ErrnoException)?.code;
          if (code === "ETIMEOUT" || timedOut) {
            return { resolves: false, reason: "DNS timeout", timedOut: true };
          }
          return { resolves: false, reason: "No DNS records" };
        }
      }
    })();
    return Promise.race([
      lookup,
      dnsTimeout({
        resolves: false,
        reason: "DNS timeout",
        timedOut: true,
      }),
    ]);
  });
}

async function lookupMx(
  domain: string,
): Promise<{ hasMx: boolean; hosts: string[]; reason?: string; timedOut?: boolean }> {
  return withDnsSlot(async () => {
    const lookup = (async () => {
      let lastCode: string | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const records = await dnsPromises.resolveMx(domain);
          const hosts = records
            .sort((a, b) => a.priority - b.priority)
            .map((r) => r.exchange.toLowerCase());
          return { hasMx: hosts.length > 0, hosts };
        } catch (err) {
          lastCode = (err as NodeJS.ErrnoException)?.code;
          if (!isTransientDnsError(lastCode)) {
            return { hasMx: false, hosts: [], reason: "No MX records" };
          }
          await sleepMs(150 * (attempt + 1));
        }
      }
      return {
        hasMx: false,
        hosts: [] as string[],
        reason: "MX timeout",
        timedOut: true,
      };
    })();
    return Promise.race([
      lookup,
      dnsTimeout({
        hasMx: false,
        hosts: [] as string[],
        reason: "MX timeout",
        timedOut: true,
      }),
    ]);
  });
}

async function getDomainDns(domain: string): Promise<{
  resolves: boolean;
  hasMx: boolean;
  mxHosts: string[];
  isCatchAll: boolean | null;
  timedOut?: boolean;
}> {
  const cached = await getCachedDomain(domain);
  if (cached) {
    return {
      resolves: cached.resolves,
      hasMx: cached.hasMx,
      mxHosts: cached.mxHosts,
      isCatchAll: cached.isCatchAll,
    };
  }

  const mx = await lookupMx(domain);
  if (mx.timedOut) {
    return {
      resolves: false,
      hasMx: false,
      mxHosts: [],
      isCatchAll: null,
      timedOut: true,
    };
  }

  let resolves = mx.hasMx;
  if (!resolves) {
    const resolveResult = await resolveDomainHosts(domain);
    if (resolveResult.timedOut) {
      return {
        resolves: false,
        hasMx: false,
        mxHosts: [],
        isCatchAll: null,
        timedOut: true,
      };
    }
    resolves = resolveResult.resolves;
  }

  await upsertDomainCache({
    domain,
    resolves,
    hasMx: mx.hasMx,
    mxHosts: mx.hosts,
  });

  const row = await getCachedDomain(domain);
  return {
    resolves,
    hasMx: mx.hasMx,
    mxHosts: mx.hosts,
    isCatchAll: row?.isCatchAll ?? null,
    timedOut: false,
  };
}

async function bouncedGeneratedCountForDomain(domain: string): Promise<number> {
  return prisma.prospectEmail.count({
    where: {
      status: "BOUNCED",
      source: "GENERATED",
      prospect: {
        deletedAt: null,
        organization: { domain: domain.toLowerCase() },
      },
    },
  });
}

async function isCatchAllSuspected(domain: string): Promise<{
  flagged: boolean;
  reason?: string;
}> {
  const dnsInfo = await getDomainDns(domain);
  if (dnsInfo.isCatchAll === true) {
    return { flagged: true, reason: "Domain marked catch-all" };
  }
  const orgDomain = await prisma.organizationDomain.findUnique({
    where: { domain: domain.toLowerCase() },
    select: { isCatchAll: true },
  });
  if (orgDomain?.isCatchAll) {
    return { flagged: true, reason: "Organization domain is catch-all" };
  }
  const bounced = await bouncedGeneratedCountForDomain(domain);
  if (bounced >= 2) {
    return {
      flagged: true,
      reason: `${bounced} bounced generated addresses at this domain`,
    };
  }
  return { flagged: false };
}

/**
 * Local-only mapping. Never returns VALID or CONFIRMED.
 */
export function mapLocalStatus(input: {
  stages: VerifyStageResults;
  candidateScore?: number | null;
}): ProspectEmailStatus {
  if (input.stages.unknown.flagged) return "UNKNOWN";
  if (!input.stages.syntax.ok) return "INVALID";
  if (!input.stages.domainResolves.ok || !input.stages.mx.ok) return "INVALID";
  if (input.stages.disposable.flagged) return "DISPOSABLE";
  if (input.stages.webmail.flagged) return "WEBMAIL";
  if (input.stages.role.flagged) return "ROLE";
  if (input.stages.catchAll.flagged) return "ACCEPT_ALL";
  if (input.candidateScore != null && input.candidateScore >= 70) {
    return "LIKELY";
  }
  return "UNVERIFIED";
}

export function stagesToSubChecks(stages: VerifyStageResults): VerificationSubChecks {
  return {
    syntax: stages.syntax.ok,
    domainExists: stages.domainResolves.ok,
    mx: stages.mx.ok,
    disposable: stages.disposable.flagged === true,
    webmail: stages.webmail.flagged,
    role: stages.role.flagged,
    gibberish: stages.gibberish.flagged,
    smtpConnect: null,
    mailboxExists: null,
    acceptAll: stages.catchAll.flagged,
    blocked: stages.unknown.flagged,
  };
}

/**
 * Stage 1 free checks. A local result never produces VALID.
 */
export async function verifyEmail(
  email: string,
  options?: {
    candidateScore?: number | null;
  },
): Promise<VerifyEmailResult> {
  const normalized = normalizeEmail(email);
  const domain = extractDomain(normalized);
  const local = normalized.split("@")[0] ?? "";

  const syntax = validateSyntax(normalized);
  const stages: VerifyStageResults = {
    syntax,
    domainResolves: { ok: false, reason: "No domain" },
    mx: { ok: false, reason: "Skipped" },
    disposable: { ok: true, flagged: false },
    webmail: { flagged: false },
    role: { flagged: false },
    gibberish: { flagged: false },
    catchAll: { flagged: false },
    unknown: { flagged: false },
  };

  if (!syntax.ok || !domain) {
    return finish("INVALID", stages, domain ?? "");
  }

  stages.disposable = {
    ok: !isDisposableDomain(domain),
    flagged: isDisposableDomain(domain),
  };
  stages.webmail = { flagged: isWebmailDomain(domain) };
  stages.role = { flagged: isRoleLocalPart(local) };
  stages.gibberish = { flagged: isGibberishLocalPart(local) };

  if (stages.disposable.flagged) {
    return finish("DISPOSABLE", stages, domain);
  }

  const dnsInfo = await getDomainDns(domain);
  if (dnsInfo.timedOut) {
    stages.unknown = { flagged: true, reason: "DNS timeout" };
    stages.domainResolves = { ok: false, reason: "DNS timeout" };
    return finish("UNKNOWN", stages, domain);
  }

  stages.domainResolves = {
    ok: dnsInfo.resolves,
    reason: dnsInfo.resolves ? undefined : "Domain does not resolve",
  };
  stages.mx = {
    ok: dnsInfo.hasMx,
    hosts: dnsInfo.mxHosts,
    reason: dnsInfo.hasMx ? undefined : "No MX records",
  };

  if (stages.webmail.flagged) {
    return finish("WEBMAIL", stages, domain);
  }
  if (stages.role.flagged) {
    return finish("ROLE", stages, domain);
  }

  const catchAll = await isCatchAllSuspected(domain);
  stages.catchAll = catchAll;

  const status = mapLocalStatus({
    stages,
    candidateScore: options?.candidateScore,
  });

  return finish(status, stages, domain);
}

function finish(
  status: ProspectEmailStatus,
  stages: VerifyStageResults,
  domain: string,
): VerifyEmailResult {
  return {
    status,
    stages,
    subChecks: stagesToSubChecks(stages),
    checkedAt: new Date().toISOString(),
    domain,
  };
}

export async function getDomainDnsInfo(domain: string): Promise<{
  resolves: boolean;
  hasMx: boolean;
  mxHosts: string[];
  isCatchAll: boolean | null;
  timedOut?: boolean;
}> {
  return getDomainDns(domain);
}

export async function domainHasMx(domain: string): Promise<boolean> {
  const info = await getDomainDns(domain.trim().toLowerCase());
  return info.hasMx;
}

export async function getDomainScore(domain: string): Promise<number> {
  return (await domainHasMx(domain)) ? 1 : 0.3;
}

export function clearMxCacheForTests(): void {
  // in-memory cache removed; tests use DB or mocks
}

export function localSkipsProvider(status: ProspectEmailStatus): boolean {
  return (
    status === "INVALID" ||
    status === "DISPOSABLE" ||
    status === "WEBMAIL"
  );
}
