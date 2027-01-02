import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { BackgroundJob, Prisma } from "@prisma/client";

const SAFE_RESULT_KEYS = [
  "foundFree",
  "foundProvider",
  "notFound",
  "creditsUsed",
  "creditsSpent",
  "stoppedReason",
] as const;

export type SafeJobResult = {
  foundFree?: number;
  foundProvider?: number;
  notFound?: number;
  creditsUsed?: number;
  creditsSpent?: number;
  stoppedReason?: string;
};

export function jobOwnerUserId(payload: Prisma.JsonValue | null | undefined): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const userId = (payload as { userId?: unknown }).userId;
  return typeof userId === "string" && userId.length > 0 ? userId : null;
}

export function sanitizeJobResult(
  payload: Prisma.JsonValue | null | undefined,
): SafeJobResult | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const src = payload as Record<string, unknown>;
  const result: SafeJobResult = {};
  for (const key of SAFE_RESULT_KEYS) {
    const value = src[key];
    if (key === "stoppedReason") {
      if (typeof value === "string") result.stoppedReason = value;
      continue;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      result[key] = value;
    }
  }
  return Object.keys(result).length ? result : null;
}

export function serializeJobForClient(job: BackgroundJob) {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    total: job.total,
    processed: job.processed,
    errors: job.errors,
    result: sanitizeJobResult(job.payload),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export async function resolveJobOwnerId(job: {
  id: string;
  payload: Prisma.JsonValue | null;
}): Promise<string | null> {
  const fromPayload = jobOwnerUserId(job.payload);
  if (fromPayload) return fromPayload;
  const exp = await prisma.prospectExport.findFirst({
    where: { backgroundJobId: job.id },
    select: { userId: true },
  });
  return exp?.userId ?? null;
}

export function canViewJob(session: SessionUser, ownerId: string | null): boolean {
  if (session.permissions?.includes("jobs.view_all") || session.access?.isAdmin) {
    return true;
  }
  return ownerId != null && ownerId === session.id;
}

export async function listVisibleActiveJobs(session: SessionUser) {
  const jobs = await prisma.backgroundJob.findMany({
    where: { status: { in: ["PENDING", "RUNNING"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  if (session.permissions?.includes("jobs.view_all") || session.access?.isAdmin) {
    return jobs.slice(0, 3).map((job) => ({
      id: job.id,
      type: job.type,
      status: job.status,
      total: job.total,
      processed: job.processed,
      errors: job.errors,
    }));
  }

  const visible = [];
  for (const job of jobs) {
    const ownerId = await resolveJobOwnerId(job);
    if (canViewJob(session, ownerId)) {
      visible.push({
        id: job.id,
        type: job.type,
        status: job.status,
        total: job.total,
        processed: job.processed,
        errors: job.errors,
      });
    }
    if (visible.length >= 3) break;
  }
  return visible;
}
