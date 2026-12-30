import type { SessionUser } from "@/lib/auth";
import { prisma, type DbTransactionClient } from "@/lib/db";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { verifyEmail, localSkipsProvider } from "@/modules/intelligence/verify";
import { getCatchAllReuse, markDomainCatchAll } from "@/modules/intelligence/catch-all";
import {
  getVerificationSettings,
  type VerificationSettings,
} from "@/modules/intelligence/verification-settings";
import {
  budgetExhausted,
  getBudgetSnapshot,
} from "@/modules/intelligence/verification-budget";
import {
  orderedProviders,
  verifyWithFallback,
} from "@/modules/intelligence/providers/verification";
import type { VerificationProvider } from "@/modules/intelligence/providers/verification";
import {
  resolveEmailStatus,
  type StatusAttempt,
  type VerificationSubChecks,
} from "@/modules/intelligence/verification-types";
import type {
  EmailVerificationStage,
  Prisma,
  ProspectEmailProvenance,
  ProspectEmailStatus,
} from "@prisma/client";
import { prospectVisibilityWhere } from "@/modules/prospects/service";

export type VerifyTrigger = "user" | "bulk" | "outreach" | "reverify";

type Tx = DbTransactionClient;

export function isWithinReverifyWindow(
  lastVerifiedAt: Date | null,
  reVerifyDays: number,
  now = new Date(),
): boolean {
  if (!lastVerifiedAt) return false;
  const ms = reVerifyDays * 24 * 60 * 60 * 1000;
  return now.getTime() - lastVerifiedAt.getTime() < ms;
}

export function isStale(
  nextVerifyAt: Date | null,
  lastVerifiedAt: Date | null,
  reVerifyDays: number,
  now = new Date(),
): boolean {
  if (nextVerifyAt) return nextVerifyAt.getTime() <= now.getTime();
  if (!lastVerifiedAt) return false;
  return !isWithinReverifyWindow(lastVerifiedAt, reVerifyDays, now);
}

export function shouldRunProvider(input: {
  trigger: VerifyTrigger;
  localStatus: ProspectEmailStatus;
  lastProviderAt: Date | null;
  reVerifyDays: number;
  catchAllReuse: boolean;
  force?: boolean;
  now?: Date;
}): { run: boolean; reason?: string } {
  if (input.force) return { run: true };
  if (localSkipsProvider(input.localStatus)) {
    return { run: false, reason: `local_${input.localStatus.toLowerCase()}` };
  }
  if (input.catchAllReuse) {
    return { run: false, reason: "catch_all_reuse" };
  }
  if (isWithinReverifyWindow(input.lastProviderAt, input.reVerifyDays, input.now)) {
    return { run: false, reason: "reverify_window" };
  }
  if (
    input.trigger === "user" ||
    input.trigger === "bulk" ||
    input.trigger === "outreach" ||
    input.trigger === "reverify"
  ) {
    return { run: true };
  }
  return { run: false, reason: "no_trigger" };
}

function attemptsFromRows(
  rows: Array<{
    stage: EmailVerificationStage;
    provider: string;
    result: ProspectEmailStatus;
    createdAt: Date;
  }>,
): StatusAttempt[] {
  return rows.map((r) => {
    let kind: StatusAttempt["kind"] = "local";
    if (r.provider === "manual") kind = "human";
    else if (r.provider === "delivery-feedback") kind = "delivery";
    else if (r.stage === "PROVIDER") kind = "provider";
    return { kind, result: r.result, createdAt: r.createdAt };
  });
}

export async function recordVerification(input: {
  prospectEmailId?: string | null;
  email: string;
  stage: EmailVerificationStage;
  provider: string;
  result: ProspectEmailStatus;
  subChecks?: VerificationSubChecks;
  score?: number | null;
  rawResponse?: Record<string, unknown> | null;
  costCredits?: number;
  durationMs?: number;
  requestedById?: string | null;
  jobId?: string | null;
  tx?: Tx;
}): Promise<{ id: string; nextStatus: ProspectEmailStatus }> {
  const db = input.tx ?? prisma;
  const row = await db.emailVerification.create({
    data: {
      prospectEmailId: input.prospectEmailId ?? null,
      email: normalizeEmail(input.email),
      stage: input.stage,
      provider: input.provider,
      result: input.result,
      subChecks: (input.subChecks ?? {}) as Prisma.InputJsonValue,
      score: input.score ?? null,
      rawResponse: (input.rawResponse ?? undefined) as
        | Prisma.InputJsonValue
        | undefined,
      costCredits: input.costCredits ?? 0,
      durationMs: input.durationMs ?? 0,
      requestedById: input.requestedById ?? null,
      jobId: input.jobId ?? null,
    },
  });

  if (!input.prospectEmailId) {
    return { id: row.id, nextStatus: input.result };
  }

  const history = await db.emailVerification.findMany({
    where: { prospectEmailId: input.prospectEmailId },
    orderBy: { createdAt: "asc" },
    select: {
      stage: true,
      provider: true,
      result: true,
      createdAt: true,
    },
  });
  const pe = await db.prospectEmail.findUnique({
    where: { id: input.prospectEmailId },
    select: { status: true, provenance: true },
  });
  const nextStatus = resolveEmailStatus(
    attemptsFromRows(history),
    pe?.status ?? "UNVERIFIED",
  );

  let provenance: ProspectEmailProvenance | undefined;
  if (nextStatus === "CONFIRMED") provenance = "CONFIRMED";
  else if (input.stage === "PROVIDER" && nextStatus === "VALID") {
    provenance = "PROVIDER_FOUND";
  } else if (input.provider === "manual") {
    provenance = "MANUAL";
  }

  const settings = await getVerificationSettings();
  const now = new Date();
  const nextVerifyAt = new Date(
    now.getTime() + settings.reVerifyDays * 24 * 60 * 60 * 1000,
  );

  await db.prospectEmail.update({
    where: { id: input.prospectEmailId },
    data: {
      status: nextStatus,
      lastVerifiedAt: now,
      nextVerifyAt,
      verificationCount: { increment: 1 },
      ...(provenance ? { provenance } : {}),
      ...(nextStatus === "CONFIRMED" || nextStatus === "BOUNCED"
        ? { verifiedAt: now }
        : {}),
    },
  });

  return { id: row.id, nextStatus };
}

export type RunVerifyResult =
  | {
      ok: true;
      status: ProspectEmailStatus;
      spentCredits: number;
      skippedProvider?: string;
      providerName?: string;
    }
  | { ok: false; error: string };

export async function runVerifyOnProspectEmail(
  session: SessionUser,
  prospectEmailId: string,
  options?: {
    trigger?: VerifyTrigger;
    force?: boolean;
    jobId?: string | null;
    providers?: VerificationProvider[];
    settings?: VerificationSettings;
  },
): Promise<RunVerifyResult> {
  const visibility = await prospectVisibilityWhere(session);
  const row = await prisma.prospectEmail.findFirst({
    where: {
      id: prospectEmailId,
      prospect: { deletedAt: null, ...visibility },
    },
    include: {
      prospect: { select: { id: true, organizationId: true } },
    },
  });
  if (!row) return { ok: false, error: "NOT_FOUND" };

  const settings = options?.settings ?? (await getVerificationSettings());
  const trigger = options?.trigger ?? "user";
  const started = Date.now();

  const local = await verifyEmail(row.email, { candidateScore: row.score });
  await recordVerification({
    prospectEmailId: row.id,
    email: row.email,
    stage: "LOCAL",
    provider: "local",
    result: local.status,
    subChecks: local.subChecks,
    durationMs: Date.now() - started,
    requestedById: session.id,
    jobId: options?.jobId,
    costCredits: 0,
  });

  const lastProvider = await prisma.emailVerification.findFirst({
    where: {
      prospectEmailId: row.id,
      stage: "PROVIDER",
      costCredits: { gt: 0 },
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  if (!(await isPaidEnrichmentEnabled())) {
    const updated = await prisma.prospectEmail.findUnique({
      where: { id: row.id },
      select: { status: true },
    });
    return {
      ok: true,
      status: updated?.status ?? local.status,
      spentCredits: 0,
      skippedProvider: "paid_enrichment_disabled",
    };
  }

  const catchAll = await getCatchAllReuse(row.email, settings.reVerifyDays);
  const decision = shouldRunProvider({
    trigger,
    localStatus: local.status,
    lastProviderAt: lastProvider?.createdAt ?? null,
    reVerifyDays: settings.reVerifyDays,
    catchAllReuse: catchAll.isCatchAll && local.status !== "INVALID",
    force: options?.force,
  });

  if (!decision.run) {
    if (decision.reason === "catch_all_reuse") {
      const rec = await recordVerification({
        prospectEmailId: row.id,
        email: row.email,
        stage: "LOCAL",
        provider: "catch-all-cache",
        result: "ACCEPT_ALL",
        subChecks: { ...local.subChecks, acceptAll: true },
        costCredits: 0,
        durationMs: Date.now() - started,
        requestedById: session.id,
        jobId: options?.jobId,
      });
      return {
        ok: true,
        status: rec.nextStatus,
        spentCredits: 0,
        skippedProvider: decision.reason,
      };
    }
    const updated = await prisma.prospectEmail.findUnique({
      where: { id: row.id },
      select: { status: true },
    });
    return {
      ok: true,
      status: updated?.status ?? local.status,
      spentCredits: 0,
      skippedProvider: decision.reason,
    };
  }

  const budget = await getBudgetSnapshot(settings, session.id);
  if (budgetExhausted(budget)) {
    return { ok: false, error: "BUDGET_EXCEEDED" };
  }

  const providers =
    options?.providers ?? orderedProviders(settings);
  if (!providers.length) {
    return { ok: true, status: local.status, spentCredits: 0, skippedProvider: "no_provider" };
  }

  const providerStarted = Date.now();
  const outcome = await verifyWithFallback(row.email, providers);
  if ("error" in outcome) {
    await recordVerification({
      prospectEmailId: row.id,
      email: row.email,
      stage: "PROVIDER",
      provider: providers[0]?.name ?? "unknown",
      result: "UNKNOWN",
      subChecks: { blocked: true },
      costCredits: 0,
      durationMs: Date.now() - providerStarted,
      requestedById: session.id,
      jobId: options?.jobId,
      rawResponse: { error: outcome.error },
    });
    return { ok: true, status: "UNKNOWN", spentCredits: 0 };
  }

  if (outcome.result.status === "ACCEPT_ALL") {
    const domain = extractDomain(row.email);
    if (domain) await markDomainCatchAll(domain);
  }

  const rec = await recordVerification({
    prospectEmailId: row.id,
    email: row.email,
    stage: "PROVIDER",
    provider: outcome.providerName,
    result: outcome.result.status,
    subChecks: outcome.result.subChecks,
    score: outcome.result.score,
    rawResponse: outcome.result.raw,
    costCredits: outcome.result.costCredits,
    durationMs: Date.now() - providerStarted,
    requestedById: session.id,
    jobId: options?.jobId,
  });

  return {
    ok: true,
    status: rec.nextStatus,
    spentCredits: outcome.result.costCredits,
    providerName: outcome.providerName,
  };
}
