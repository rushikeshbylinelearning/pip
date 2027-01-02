import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { enqueue, JOB_GENERATE_CANDIDATES } from "@/lib/queue";
import { generateCandidates } from "@/modules/intelligence/candidates";
import {
  countProspectsEligibleForEmailGen,
  listProspectsEligibleForEmailGen,
} from "@/modules/prospects/grid-query";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { prospectVisibilityWhere } from "@/modules/prospects/service";

const BATCH_SIZE = 1000;

export type GenerateCandidatesJobPayload = {
  backgroundJobId: string;
  userId: string;
  filter?: ProspectGridFilter & {
    sortModel?: ProspectGridFilter["sortModel"];
    filterModel?: Record<string, unknown>;
  };
  prospectIds?: string[];
};

export async function startGenerateCandidatesJob(
  session: SessionUser,
  input: {
    filter?: GenerateCandidatesJobPayload["filter"];
    prospectIds?: string[];
    total: number;
  },
): Promise<string> {
  const job = await prisma.backgroundJob.create({
    data: {
      type: JOB_GENERATE_CANDIDATES,
      status: "PENDING",
      total: input.total,
      payload: {
        userId: session.id,
        filter: input.filter ?? null,
        prospectIds: input.prospectIds ?? null,
        afterId: null,
      },
    },
  });

  await enqueue(
    JOB_GENERATE_CANDIDATES,
    { backgroundJobId: job.id },
    { singletonKey: `gen-candidates-${job.id}` },
  );

  return job.id;
}

export async function runGenerateCandidatesJob(payload: {
  backgroundJobId: string;
}): Promise<void> {
  const job = await prisma.backgroundJob.findUnique({
    where: { id: payload.backgroundJobId },
  });
  if (!job) return;

  const data = job.payload as Omit<
    GenerateCandidatesJobPayload,
    "backgroundJobId"
  > | null;
  if (!data?.userId) {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: "FAILED" },
    });
    return;
  }

  if (job.status === "PENDING") {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: "RUNNING" },
    });
  }

  const { requireJobAccess, ACCESS_REMOVED_MESSAGE } = await import("@/lib/job-session");
  const { PERMISSIONS } = await import("@/lib/permissions");
  const access = await requireJobAccess(data.userId, PERMISSIONS.EMAILS_FIND);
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

  const filter = data.filter ?? undefined;
  const prospectIds = data.prospectIds?.length ? data.prospectIds : undefined;
  const checkpoint = (job.payload ?? {}) as { afterId?: string | null };
  let afterId = checkpoint.afterId ?? undefined;

  if (prospectIds) {
    const visibility = await prospectVisibilityWhere(session);
    const allowed = await prisma.prospect.findMany({
      where: { id: { in: prospectIds }, deletedAt: null, ...visibility },
      select: { id: true },
    });
    const allowedSet = new Set(allowed.map((p) => p.id));
    const filteredIds = prospectIds.filter((id) => allowedSet.has(id));
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { total: filteredIds.length },
    });
    let processed = 0;
    let errors = 0;
    for (let i = 0; i < filteredIds.length; i += BATCH_SIZE) {
      const again = await requireJobAccess(data.userId, PERMISSIONS.EMAILS_FIND);
      if (!again.ok) {
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            payload: { ...data, stoppedReason: ACCESS_REMOVED_MESSAGE },
          },
        });
        return;
      }
      const chunk = filteredIds.slice(i, i + BATCH_SIZE);
      const rows = await listProspectsEligibleForEmailGen(session, filter ?? {}, {
        limit: BATCH_SIZE,
        ids: chunk,
      });
      for (const row of rows) {
        try {
          await processOneProspect(row);
          processed += 1;
        } catch {
          errors += 1;
        }
      }
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: { processed, errors },
      });
    }
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: "COMPLETED", processed, errors },
    });
    return;
  }

  for (;;) {
    const again = await requireJobAccess(data.userId, PERMISSIONS.EMAILS_FIND);
    if (!again.ok) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          payload: { ...data, stoppedReason: ACCESS_REMOVED_MESSAGE },
        },
      });
      return;
    }
    const batch = await listProspectsEligibleForEmailGen(
      session,
      filter ?? {},
      { limit: BATCH_SIZE, afterId },
    );
    if (!batch.length) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: { status: "COMPLETED", payload: { ...data, afterId, done: true } },
      });
      return;
    }

    let errors = 0;
    for (const row of batch) {
      try {
        await processOneProspect(row);
      } catch {
        errors += 1;
      }
    }

    afterId = batch[batch.length - 1]!.id;
    const current = await prisma.backgroundJob.findUnique({
      where: { id: job.id },
      select: { processed: true, errors: true },
    });

    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        processed: (current?.processed ?? 0) + batch.length,
        errors: (current?.errors ?? 0) + errors,
        payload: { ...data, afterId },
      },
    });

    if (batch.length < BATCH_SIZE) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: { status: "COMPLETED", payload: { ...data, afterId, done: true } },
      });
      return;
    }
  }
}

async function processOneProspect(row: {
  id: string;
  firstName: string;
  lastName: string;
  organizationId: string;
  domain: string;
}) {
  await generateCandidates({
    first: row.firstName,
    last: row.lastName,
    domain: row.domain,
    organizationId: row.organizationId,
    prospectId: row.id,
  });
}

export async function countForGenerateJob(
  session: SessionUser,
  input: {
    filter?: ProspectGridFilter;
    prospectIds?: string[];
  },
): Promise<number> {
  if (input.prospectIds?.length) {
    const visibility = await prospectVisibilityWhere(session);
    return prisma.prospect.count({
      where: {
        id: { in: input.prospectIds },
        deletedAt: null,
        ...visibility,
        organization: { domain: { not: null } },
        emails: { none: {} },
      },
    });
  }
  return countProspectsEligibleForEmailGen(session, input.filter ?? {});
}