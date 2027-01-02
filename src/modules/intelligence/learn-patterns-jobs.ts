import { prisma } from "@/lib/db";
import { enqueue, JOB_LEARN_PATTERNS_ALL, JOB_LEARN_PATTERNS_ORG } from "@/lib/queue";
import { learnPatternsForOrg } from "@/modules/intelligence/pattern-learn-run";

const ORG_BATCH = 500;

export async function runLearnPatternsOrg(orgId: string): Promise<void> {
  try {
    await learnPatternsForOrg(orgId);
  } catch (error) {
    console.error("[learn-patterns-org]", orgId, error);
    throw error;
  }
}

type AllPayload = { backgroundJobId: string };

export async function runLearnPatternsAll(payload: AllPayload): Promise<void> {
  const job = await prisma.backgroundJob.findUnique({
    where: { id: payload.backgroundJobId },
  });
  if (!job) return;

  const checkpoint = (job.payload ?? {}) as { offset?: number; userId?: string };
  let offset = checkpoint.offset ?? 0;
  const userId = checkpoint.userId;

  if (job.status === "PENDING") {
    const total = await prisma.organization.count({
      where: {
        domain: { not: null },
        prospects: {
          some: {
            emails: {
              some: {
                status: { notIn: ["INVALID", "BOUNCED"] },
              },
            },
          },
        },
      },
    });
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: "RUNNING", total },
    });
  }

  for (;;) {
    const orgs = await prisma.organization.findMany({
      where: {
        domain: { not: null },
        prospects: {
          some: {
            emails: {
              some: { status: { notIn: ["INVALID", "BOUNCED"] } },
            },
          },
        },
      },
      orderBy: { id: "asc" },
      skip: offset,
      take: ORG_BATCH,
      select: { id: true },
    });

    if (!orgs.length) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          payload: { offset, done: true, ...(userId ? { userId } : {}) },
        },
      });
      return;
    }

    let batchErrors = 0;
    for (const org of orgs) {
      try {
        await learnPatternsForOrg(org.id);
      } catch {
        batchErrors += 1;
      }
    }

    offset += orgs.length;
    const current = await prisma.backgroundJob.findUnique({
      where: { id: job.id },
      select: { processed: true, errors: true },
    });
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        processed: (current?.processed ?? 0) + orgs.length,
        errors: (current?.errors ?? 0) + batchErrors,
        payload: { offset, ...(userId ? { userId } : {}) },
      },
    });

    if (orgs.length < ORG_BATCH) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          payload: { offset, done: true, ...(userId ? { userId } : {}) },
        },
      });
      return;
    }
  }
}

export async function enqueueLearnPatternsForImportOrganizations(
  organizationIds: Iterable<string>,
): Promise<void> {
  const seen = new Set<string>();
  for (const orgId of organizationIds) {
    if (!orgId || seen.has(orgId)) continue;
    seen.add(orgId);
    await enqueue(
      JOB_LEARN_PATTERNS_ORG,
      { orgId },
      { singletonKey: `learn-org-${orgId}` },
    );
  }
}

export async function startLearnPatternsAllJob(userId?: string): Promise<string> {
  const job = await prisma.backgroundJob.create({
    data: {
      type: JOB_LEARN_PATTERNS_ALL,
      status: "PENDING",
      payload: userId ? { userId } : undefined,
    },
  });
  await enqueue(
    JOB_LEARN_PATTERNS_ALL,
    { backgroundJobId: job.id },
    { singletonKey: `learn-all-${job.id}` },
  );
  return job.id;
}