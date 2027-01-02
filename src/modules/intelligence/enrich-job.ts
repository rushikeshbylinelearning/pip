import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { enqueue, JOB_ENRICH_PROSPECTS } from "@/lib/queue";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { enrichProspect } from "@/modules/intelligence/enrich";
import { saveTopPermutationCandidate } from "@/modules/intelligence/permutation-save";
import { orderedFinders } from "@/modules/intelligence/providers/finder";
import { getEnrichmentSettings } from "@/modules/intelligence/enrichment-settings";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { listProspectIdsForFilter } from "@/modules/prospects/grid-query";

export async function startEnrichProspectsJob(
  session: SessionUser,
  input: {
    prospectIds?: string[];
    filter?: ProspectGridFilter;
    total: number;
  },
): Promise<string> {
  const job = await prisma.backgroundJob.create({
    data: {
      type: JOB_ENRICH_PROSPECTS,
      status: "PENDING",
      total: input.total,
      payload: {
        userId: session.id,
        prospectIds: input.prospectIds ?? null,
        filter: input.filter ?? null,
        foundFree: 0,
        foundProvider: 0,
        notFound: 0,
        creditsUsed: 0,
      },
    },
  });
  await enqueue(JOB_ENRICH_PROSPECTS, { backgroundJobId: job.id }, {
    singletonKey: `enrich-${job.id}`,
  });
  return job.id;
}

export async function runEnrichProspectsJob(payload: {
  backgroundJobId: string;
}): Promise<void> {
  const job = await prisma.backgroundJob.findUnique({
    where: { id: payload.backgroundJobId },
  });
  if (!job) return;
  const data = job.payload as {
    userId: string;
    prospectIds?: string[] | null;
    filter?: ProspectGridFilter | null;
    foundFree?: number;
    foundProvider?: number;
    notFound?: number;
    creditsUsed?: number;
    afterIndex?: number;
  } | null;
  if (!data?.userId) {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: "FAILED" },
    });
    return;
  }
  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: { status: "RUNNING" },
  });

  const { requireJobAccess, ACCESS_REMOVED_MESSAGE } = await import("@/lib/job-session");
  const { PERMISSIONS } = await import("@/lib/permissions");
  const access = await requireJobAccess(data.userId, PERMISSIONS.EMAILS_ENRICH);
  if (!access.ok) {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        payload: { ...data, stoppedReason: ACCESS_REMOVED_MESSAGE },
      },
    });
    return;
  }
  const session = access.session;

  let ids = data.prospectIds?.filter(Boolean) ?? [];
  if (!ids.length && data.filter) {
    ids = await listProspectIdsForFilter(session, data.filter, 50_000);
  }

  const paid = await isPaidEnrichmentEnabled();
  const settings = await getEnrichmentSettings();
  const finders = paid ? orderedFinders(settings) : [];
  let foundFree = data.foundFree ?? 0;
  let foundProvider = data.foundProvider ?? 0;
  let notFound = data.notFound ?? 0;
  let creditsUsed = data.creditsUsed ?? 0;
  const start = data.afterIndex ?? 0;

  for (let i = start; i < ids.length; i++) {
    if (i === start || i % 10 === 0) {
      const again = await requireJobAccess(data.userId, PERMISSIONS.EMAILS_ENRICH);
      if (!again.ok) {
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            payload: { ...data, stoppedReason: ACCESS_REMOVED_MESSAGE, afterIndex: i },
          },
        });
        return;
      }
    }
    const id = ids[i]!;
    if (!paid) {
      const saved = await saveTopPermutationCandidate(id);
      if (saved) foundFree += 1;
      else notFound += 1;
      if (i % 10 === 0) {
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: {
            processed: i + 1,
            payload: { ...data, foundFree, foundProvider, notFound, creditsUsed, afterIndex: i + 1 },
          },
        });
      }
      continue;
    }
    const res = await enrichProspect(session, id, {
      finders,
      jobId: job.id,
    });
    if (res.ok) {
      if (res.source === "existing" || res.source === "pattern") foundFree += 1;
      else if (res.source === "finder") foundProvider += 1;
      else notFound += 1;
      creditsUsed += res.creditsUsed;
    } else if (res.error === "BUDGET_EXCEEDED") {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          processed: i,
          payload: {
            ...data,
            foundFree,
            foundProvider,
            notFound,
            creditsUsed,
            afterIndex: i,
            stoppedReason: "BUDGET_EXCEEDED",
          },
        },
      });
      return;
    } else {
      notFound += 1;
    }
    if (i % 10 === 0) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          processed: i + 1,
          payload: { ...data, foundFree, foundProvider, notFound, creditsUsed, afterIndex: i + 1 },
        },
      });
    }
  }

  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: {
      status: "COMPLETED",
      processed: ids.length,
      payload: {
        ...data,
        foundFree,
        foundProvider,
        notFound,
        creditsUsed,
        done: true,
      },
    },
  });
}
