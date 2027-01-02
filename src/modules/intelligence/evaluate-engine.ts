import { prisma } from "@/lib/db";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import { generateCandidates } from "@/modules/intelligence/candidates";
import { getAiRuntime } from "@/modules/intelligence/ai/client";
import { nameNeedsAi } from "@/modules/intelligence/ai/triggers";
import { suggestedLikelyThreshold } from "@/modules/intelligence/scoring";
import { getScoringSettings } from "@/modules/intelligence/scoring-settings";
import { Prisma } from "@prisma/client";

export type HitBucket = { n: number; top1: number; top3: number };

export function emptyBucket(): HitBucket {
  return { n: 0, top1: 0, top3: 0 };
}

export function recordHit(
  bucket: HitBucket,
  rank: number | null,
): HitBucket {
  const n = bucket.n + 1;
  const top1 = bucket.top1 + (rank === 1 ? 1 : 0);
  const top3 = bucket.top3 + (rank != null && rank <= 3 ? 1 : 0);
  return { n, top1, top3 };
}

export function hitRate(bucket: HitBucket, kind: "top1" | "top3"): number {
  if (!bucket.n) return 0;
  return (kind === "top1" ? bucket.top1 : bucket.top3) / bucket.n;
}

export function rankOfEmail(
  candidates: Array<{ email: string }>,
  trueEmail: string,
): number | null {
  const want = normalizeEmail(trueEmail);
  const idx = candidates.findIndex((c) => normalizeEmail(c.email) === want);
  return idx >= 0 ? idx + 1 : null;
}

export async function runEvaluateEngineJob(payload: {
  backgroundJobId: string;
}): Promise<void> {
  const job = await prisma.backgroundJob.findUnique({
    where: { id: payload.backgroundJobId },
  });
  if (!job) return;
  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: { status: "RUNNING" },
  });

  const run = await prisma.engineEvaluationRun.create({
    data: {},
  });

  const holdout = await pickHoldout(5000);
  const scoring = await getScoringSettings();
  const aiRuntime = null; // Paid providers and AI stay off until Stage 3.
  void getAiRuntime;
  const byLabel: Record<string, HitBucket> = {
    LIKELY: emptyBucket(),
    POSSIBLE: emptyBucket(),
    LOW: emptyBucket(),
  };
  const byPatternStatus: Record<string, HitBucket> = {};
  const byMxProvider: Record<string, HitBucket> = {};
  let top1 = 0;
  let top3 = 0;
  let missed = 0;
  let aiTriggered = 0;
  let aiOffTop1 = 0;
  let aiOffTop3 = 0;
  let aiOnTop1 = 0;
  let aiOnTop3 = 0;
  let aiCostUsd = 0;

  for (let i = 0; i < holdout.length; i++) {
    const row = holdout[i]!;
    const domain = extractDomain(row.email);
    if (!domain) continue;
    const candidates = await generateCandidates(
      {
        first: row.firstName,
        last: row.lastName,
        domain,
        organizationId: row.organizationId ?? undefined,
        prospectId: row.prospectId,
      },
      { persist: false, excludeEmail: row.email, skipAi: true },
    );
    const rank = rankOfEmail(candidates, row.email);
    const status = candidates[0]?.patternConfidence?.status;
    const triggered =
      nameNeedsAi(row.firstName, row.lastName) ||
      status === "WEAK" ||
      status === "CONFLICTED";
    if (triggered && aiRuntime) {
      aiTriggered += 1;
      if (rank === 1) aiOffTop1 += 1;
      if (rank != null && rank <= 3) aiOffTop3 += 1;
      const withAi = await generateCandidates(
        {
          first: row.firstName,
          last: row.lastName,
          domain,
          organizationId: row.organizationId ?? undefined,
          prospectId: row.prospectId,
        },
        { persist: false, excludeEmail: row.email },
      );
      const rankAi = rankOfEmail(withAi, row.email);
      if (rankAi === 1) aiOnTop1 += 1;
      if (rankAi != null && rankAi <= 3) aiOnTop3 += 1;
    }
    const top = candidates[0];
    const label = top?.label ?? "LOW";
    if (rank === 1) top1 += 1;
    if (rank != null && rank <= 3) top3 += 1;
    if (rank == null) missed += 1;
    byLabel[label] = recordHit(byLabel[label] ?? emptyBucket(), rank);
    const pStatus = top?.patternConfidence?.status ?? "none";
    byPatternStatus[pStatus] = recordHit(
      byPatternStatus[pStatus] ?? emptyBucket(),
      rank,
    );
    const mx = row.mxProvider ?? "OTHER";
    byMxProvider[mx] = recordHit(byMxProvider[mx] ?? emptyBucket(), rank);

    if (i % 25 === 0) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: { processed: i + 1, total: holdout.length },
      });
    }
  }

  const likelyRate = hitRate(byLabel.LIKELY ?? emptyBucket(), "top1");
  const suggested = suggestedLikelyThreshold(likelyRate, scoring.likelyThreshold);
  if (aiRuntime) {
    const spend = await prisma.aiCall.aggregate({
      where: { createdAt: { gte: run.startedAt }, cacheHit: false },
      _sum: { costUsd: true },
    });
    aiCostUsd = spend._sum.costUsd ?? 0;
  }

  await prisma.engineEvaluationRun.update({
    where: { id: run.id },
    data: {
      finishedAt: new Date(),
      sampleSize: holdout.length,
      top1Hits: top1,
      top3Hits: top3,
      missed,
      byLabel: byLabel as unknown as Prisma.InputJsonValue,
      byPatternStatus: byPatternStatus as unknown as Prisma.InputJsonValue,
      byMxProvider: byMxProvider as unknown as Prisma.InputJsonValue,
      suggestedThresholds: suggested
        ? { likelyThreshold: suggested }
        : undefined,
      aiComparison: aiRuntime
        ? {
            triggeredN: aiTriggered,
            offTop1Rate: aiTriggered ? aiOffTop1 / aiTriggered : 0,
            offTop3Rate: aiTriggered ? aiOffTop3 / aiTriggered : 0,
            onTop1Rate: aiTriggered ? aiOnTop1 / aiTriggered : 0,
            onTop3Rate: aiTriggered ? aiOnTop3 / aiTriggered : 0,
            extraTop1Hits: aiOnTop1 - aiOffTop1,
            extraTop3Hits: aiOnTop3 - aiOffTop3,
            costUsd: aiCostUsd,
            costPerExtraHit:
              aiOnTop1 - aiOffTop1 > 0
                ? aiCostUsd / (aiOnTop1 - aiOffTop1)
                : null,
            improved: aiOnTop1 > aiOffTop1,
          }
        : Prisma.DbNull,
    },
  });

  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: {
      status: "COMPLETED",
      processed: holdout.length,
      total: holdout.length,
      payload: { evaluationRunId: run.id },
    },
  });
}

export async function pickHoldout(limit: number) {
  const rows = await prisma.prospectEmail.findMany({
    where: {
      source: { in: ["IMPORTED", "CONFIRMED"] },
      prospect: { deletedAt: null, organizationId: { not: null } },
    },
    select: {
      email: true,
      prospectId: true,
      prospect: {
        select: {
          firstName: true,
          lastName: true,
          organizationId: true,
          organization: {
            select: {
              orgDomains: {
                where: { isPrimary: true },
                select: { mxProvider: true },
                take: 1,
              },
            },
          },
        },
      },
    },
    orderBy: { id: "asc" },
    take: limit,
  });
  return rows.map((r) => ({
    email: r.email,
    prospectId: r.prospectId,
    firstName: r.prospect.firstName,
    lastName: r.prospect.lastName,
    organizationId: r.prospect.organizationId,
    mxProvider: r.prospect.organization?.orgDomains[0]?.mxProvider ?? null,
  }));
}

export async function evaluateHoldoutAccuracy(options?: {
  persistRun?: boolean;
  skipAi?: boolean;
}): Promise<{
  runId: string | null;
  sampleSize: number;
  top1Hits: number;
  top3Hits: number;
  missed: number;
  top1: number;
  top3: number;
}> {
  const persistRun = options?.persistRun !== false;
  const skipAi = options?.skipAi !== false;
  const run = persistRun
    ? await prisma.engineEvaluationRun.create({
        data: { kind: "holdout" },
      })
    : null;
  const holdout = await pickHoldout(5000);
  let top1 = 0;
  let top3 = 0;
  let missed = 0;
  const byLabel: Record<string, HitBucket> = {
    LIKELY: emptyBucket(),
    POSSIBLE: emptyBucket(),
    LOW: emptyBucket(),
  };

  for (const row of holdout) {
    const domain = extractDomain(row.email);
    if (!domain) continue;
    const candidates = await generateCandidates(
      {
        first: row.firstName,
        last: row.lastName,
        domain,
        organizationId: row.organizationId ?? undefined,
        prospectId: row.prospectId,
      },
      { persist: false, excludeEmail: row.email, skipAi },
    );
    const rank = rankOfEmail(candidates, row.email);
    if (rank === 1) top1 += 1;
    if (rank != null && rank <= 3) top3 += 1;
    if (rank == null) missed += 1;
    const label = candidates[0]?.label ?? "LOW";
    byLabel[label] = recordHit(byLabel[label] ?? emptyBucket(), rank);
  }

  if (run) {
    await prisma.engineEvaluationRun.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        sampleSize: holdout.length,
        top1Hits: top1,
        top3Hits: top3,
        missed,
        byLabel: byLabel as unknown as Prisma.InputJsonValue,
        kind: "holdout",
        holdoutMeta: {
          excludeEmail: true,
          recompute: true,
          people: holdout.map((h) => h.prospectId),
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  return {
    runId: run?.id ?? null,
    sampleSize: holdout.length,
    top1Hits: top1,
    top3Hits: top3,
    missed,
    top1: holdout.length ? top1 / holdout.length : 0,
    top3: holdout.length ? top3 / holdout.length : 0,
  };
}

export async function startEvaluateEngineJob(userId: string): Promise<string> {
  const { enqueue, JOB_EVALUATE_ENGINE } = await import("@/lib/queue");
  const job = await prisma.backgroundJob.create({
    data: {
      type: JOB_EVALUATE_ENGINE,
      status: "PENDING",
      payload: { userId },
    },
  });
  await enqueue(JOB_EVALUATE_ENGINE, { backgroundJobId: job.id }, {
    singletonKey: `evaluate-engine-${job.id}`,
  });
  return job.id;
}
