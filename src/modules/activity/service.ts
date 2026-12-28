import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { prospectVisibilityWhere } from "@/modules/prospects/service";
import {
  ActivityType,
  Prisma,
  type ProspectStatus,
} from "@prisma/client";

export type LogActivityInput = {
  prospectId: string;
  type: ActivityType;
  campaignId?: string | null;
  emailAccount?: string | null;
  subject?: string | null;
  body?: string | null;
  occurredAt: Date;
};

const CONTACT_TYPES: ActivityType[] = [
  ActivityType.EMAIL_SENT,
  ActivityType.EMAIL_RECEIVED,
  ActivityType.CALL,
  ActivityType.MEETING,
];

function statusAfterActivity(
  current: ProspectStatus,
  type: ActivityType,
): ProspectStatus | null {
  if (type === ActivityType.EMAIL_RECEIVED && current !== "REPLIED") {
    return "REPLIED";
  }
  if (
    CONTACT_TYPES.includes(type) &&
    (current === "NEW" || current === "IN_PROGRESS")
  ) {
    return "CONTACTED";
  }
  return null;
}

export async function logActivity(
  session: SessionUser,
  input: LogActivityInput,
): Promise<
  | { ok: true; activityId: string }
  | { ok: false; error: "NOT_FOUND" | "FORBIDDEN" }
> {
  const visibilityWhere = await prospectVisibilityWhere(session);

  return prisma.$transaction(async (tx) => {
    const prospect = await tx.prospect.findFirst({
      where: {
        id: input.prospectId,
        deletedAt: null,
        ...visibilityWhere,
      },
    });
    if (!prospect) {
      return { ok: false as const, error: "NOT_FOUND" as const };
    }

    const activity = await tx.activity.create({
      data: {
        prospectId: input.prospectId,
        userId: session.id,
        type: input.type,
        campaignId: input.campaignId ?? undefined,
        emailAccount: input.emailAccount ?? undefined,
        subject: input.subject ?? undefined,
        body: input.body ?? undefined,
        occurredAt: input.occurredAt,
      },
    });

    if (input.campaignId) {
      await tx.campaignProspect.upsert({
        where: {
          campaignId_prospectId: {
            campaignId: input.campaignId,
            prospectId: input.prospectId,
          },
        },
        create: {
          campaignId: input.campaignId,
          prospectId: input.prospectId,
        },
        update: {},
      });
    }

    const nextStatus = statusAfterActivity(prospect.status, input.type);
    if (nextStatus && nextStatus !== prospect.status) {
      const updated = await tx.prospect.update({
        where: { id: prospect.id },
        data: { status: nextStatus, version: { increment: 1 } },
      });
      await tx.activity.create({
        data: {
          prospectId: prospect.id,
          userId: session.id,
          type: ActivityType.STATUS_CHANGE,
          occurredAt: input.occurredAt,
          body: `Status: ${prospect.status} → ${nextStatus}`,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: session.id,
          entityType: "Prospect",
          entityId: prospect.id,
          action: "STATUS_CHANGE",
          oldValues: { status: prospect.status, version: prospect.version },
          newValues: { status: updated.status, version: updated.version },
        },
      });
    }

    return { ok: true as const, activityId: activity.id };
  });
}

export async function listActivities(
  prospectId: string,
  cursor?: string,
  limit = 30,
) {
  const where: Prisma.ActivityWhereInput = { prospectId };
  if (cursor) {
    where.occurredAt = { lt: new Date(cursor) };
  }

  const rows = await prisma.activity.findMany({
    where,
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    include: {
      user: { select: { id: true, name: true } },
      campaign: { select: { id: true, name: true } },
    },
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore
    ? items[items.length - 1]!.occurredAt.toISOString()
    : null;

  return { items, nextCursor };
}

export async function lastActivityFor(
  prospectIds: string[],
): Promise<Map<string, Date>> {
  if (!prospectIds.length) return new Map();
  const rows = await prisma.$queryRaw<{ prospectId: string; lastAt: Date }[]>`
    SELECT "prospectId", MAX("occurredAt") AS "lastAt"
    FROM "Activity"
    WHERE "prospectId" IN (${Prisma.join(prospectIds.map((id) => Prisma.sql`${id}::uuid`))})
    GROUP BY "prospectId"
  `;
  return new Map(rows.map((r) => [r.prospectId, r.lastAt]));
}