import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { enqueue, JOB_VERIFY_EMAILS } from "@/lib/queue";
import { runVerifyOnProspectEmail } from "@/modules/intelligence/verification-policy";
import { setDnsConcurrencyLimit } from "@/modules/intelligence/verify";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import {
  countProspectEmailsForVerification,
  listProspectEmailIdsForVerification,
} from "@/modules/prospects/grid-query";
import { getVerificationSettings } from "@/modules/intelligence/verification-settings";
import { getBudgetSnapshot } from "@/modules/intelligence/verification-budget";
import { orderedProviders } from "@/modules/intelligence/providers/verification";

const BATCH_SIZE = 100;

export type VerifyEmailsJobPayload = {
  userId: string;
  role: SessionUser["role"];
  filter?: ProspectGridFilter & {
    filterModel?: Record<string, unknown>;
    sortModel?: ProspectGridFilter["sortModel"];
  };
  prospectEmailIds?: string[];
  prospectIds?: string[];
  force?: boolean;
  confirmed?: boolean;
  estimatedCredits?: number;
  creditsSpent?: number;
  stoppedReason?: string | null;
};

function sessionFromPayload(p: VerifyEmailsJobPayload): SessionUser {
  return {
    id: p.userId,
    email: "",
    name: "",
    role: p.role,
  };
}

export async function estimateVerifyJob(
  session: SessionUser,
  input: {
    filter?: ProspectGridFilter;
    prospectEmailIds?: string[];
    prospectIds?: string[];
  },
): Promise<{
  count: number;
  estimatedCredits: number;
  remainingBudget: number;
  costPerCheck: number;
}> {
  const count = await countProspectEmailsForVerification(session, input);
  const settings = await getVerificationSettings();
  const budget = await getBudgetSnapshot(settings, session.id);
  const providers = orderedProviders(settings);
  const costPerCheck = providers[0]?.costPerCheck ?? 1;
  return {
    count,
    estimatedCredits: count * costPerCheck,
    remainingBudget: budget.remaining,
    costPerCheck,
  };
}

export async function startVerifyEmailsJob(
  session: SessionUser,
  input: {
    total: number;
    filter?: VerifyEmailsJobPayload["filter"];
    prospectEmailIds?: string[];
    prospectIds?: string[];
    force?: boolean;
    confirmed?: boolean;
    estimatedCredits?: number;
  },
): Promise<string> {
  const job = await prisma.backgroundJob.create({
    data: {
      type: JOB_VERIFY_EMAILS,
      status: "PENDING",
      total: input.total,
      payload: {
        userId: session.id,
        role: session.role,
        filter: input.filter ?? null,
        prospectEmailIds: input.prospectEmailIds ?? null,
        prospectIds: input.prospectIds ?? null,
        force: input.force ?? false,
        confirmed: input.confirmed ?? false,
        estimatedCredits: input.estimatedCredits ?? null,
        creditsSpent: 0,
        afterId: null,
      },
    },
  });

  await enqueue(
    JOB_VERIFY_EMAILS,
    { backgroundJobId: job.id },
    { singletonKey: `verify-emails-${job.id}` },
  );

  return job.id;
}

export async function countForVerifyJob(
  session: SessionUser,
  input: {
    filter?: ProspectGridFilter;
    prospectEmailIds?: string[];
    prospectIds?: string[];
  },
): Promise<number> {
  return countProspectEmailsForVerification(session, input);
}

export async function runVerifyEmailsJob(payload: {
  backgroundJobId: string;
}): Promise<void> {
  setDnsConcurrencyLimit(20);

  const job = await prisma.backgroundJob.findUnique({
    where: { id: payload.backgroundJobId },
  });
  if (!job) return;

  const data = job.payload as VerifyEmailsJobPayload & {
    afterId?: string | null;
  } | null;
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

  const jobId = job.id;
  const session = sessionFromPayload(data);
  const settings = await getVerificationSettings();
  const providers = orderedProviders(settings);
  const filter = data.filter ?? undefined;
  const emailIds = data.prospectEmailIds?.length
    ? data.prospectEmailIds
    : undefined;
  const prospectIds = data.prospectIds?.length ? data.prospectIds : undefined;
  let afterId = data.afterId ?? undefined;
  let creditsSpent = data.creditsSpent ?? 0;

  async function processId(id: string): Promise<"ok" | "error" | "budget"> {
    const budget = await getBudgetSnapshot(settings, session.id);
    if (budget.remaining <= 0) return "budget";
    const res = await runVerifyOnProspectEmail(session, id, {
      trigger: "bulk",
      force: data!.force,
      jobId,
      providers,
      settings,
    });
    if (res.ok) {
      creditsSpent += res.spentCredits;
      return "ok";
    }
    if (res.error === "BUDGET_EXCEEDED") return "budget";
    return "error";
  }

  if (emailIds) {
    let processed = job.processed;
    let errors = job.errors;
    const startIndex = afterId ? emailIds.indexOf(afterId) + 1 : 0;
    for (let i = Math.max(0, startIndex); i < emailIds.length; i += BATCH_SIZE) {
      const chunk = emailIds.slice(i, i + BATCH_SIZE);
      for (const id of chunk) {
        const res = await processId(id);
        if (res === "budget") {
          await prisma.backgroundJob.update({
            where: { id: job.id },
            data: {
              status: "COMPLETED",
              processed,
              errors,
              payload: {
                ...data,
                afterId: id,
                creditsSpent,
                stoppedReason: "BUDGET_EXCEEDED",
              },
            },
          });
          return;
        }
        if (res === "ok") processed += 1;
        else errors += 1;
        afterId = id;
      }
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          processed,
          errors,
          payload: { ...data, afterId, creditsSpent },
        },
      });
    }
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: "COMPLETED",
        processed,
        errors,
        payload: { ...data, afterId, creditsSpent, done: true },
      },
    });
    return;
  }

  for (;;) {
    const ids = await listProspectEmailIdsForVerification(
      session,
      filter ?? {},
      {
        limit: BATCH_SIZE,
        afterId,
        prospectIds: prospectIds,
      },
    );
    if (!ids.length) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          payload: { ...data, afterId, creditsSpent, done: true, stoppedReason: null },
        },
      });
      return;
    }

    let batchErrors = 0;
    let batchOk = 0;
    for (const id of ids) {
      const res = await processId(id);
      if (res === "budget") {
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: {
            processed: job.processed + batchOk,
            errors: job.errors + batchErrors,
            status: "COMPLETED",
            payload: {
              ...data,
              afterId: id,
              creditsSpent,
              stoppedReason: "BUDGET_EXCEEDED",
            },
          },
        });
        return;
      }
      if (res === "ok") batchOk += 1;
      else batchErrors += 1;
    }

    afterId = ids[ids.length - 1]!;
    const current = await prisma.backgroundJob.findUnique({
      where: { id: job.id },
      select: { processed: true, errors: true },
    });
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        processed: (current?.processed ?? 0) + batchOk,
        errors: (current?.errors ?? 0) + batchErrors,
        payload: { ...data, afterId, creditsSpent },
      },
    });

    if (ids.length < BATCH_SIZE) {
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          payload: { ...data, afterId, creditsSpent, done: true },
        },
      });
      return;
    }
  }
}
