import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { learnPatternsForOrgDebounced } from "@/modules/intelligence/learn-debounce";
import { recordVerification, runVerifyOnProspectEmail } from "@/modules/intelligence/verification-policy";
import { prospectVisibilityWhere } from "@/modules/prospects/service";
import { ActivityType, type ProspectEmailStatus } from "@prisma/client";

export { runVerifyOnProspectEmail };

export async function applyProspectEmailAction(
  session: SessionUser,
  prospectEmailId: string,
  action: "confirm" | "bounced" | "wrong" | "primary",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const visibility = await prospectVisibilityWhere(session);
  const row = await prisma.prospectEmail.findFirst({
    where: {
      id: prospectEmailId,
      prospect: { deletedAt: null, ...visibility },
    },
    include: {
      prospect: {
        select: { id: true, organizationId: true, organization: true },
      },
    },
  });
  if (!row) return { ok: false, error: "NOT_FOUND" };

  const orgId = row.prospect.organizationId;

  await prisma.$transaction(async (tx) => {
    if (action === "primary") {
      await tx.prospectEmail.updateMany({
        where: { prospectId: row.prospectId },
        data: { isPrimary: false },
      });
      await tx.prospectEmail.update({
        where: { id: row.id },
        data: { isPrimary: true },
      });
      await tx.auditLog.create({
        data: {
          userId: session.id,
          entityType: "ProspectEmail",
          entityId: row.id,
          action: "EMAIL_SET_PRIMARY",
          oldValues: { isPrimary: row.isPrimary },
          newValues: { isPrimary: true },
        },
      });
      return;
    }

    if (action === "confirm") {
      await tx.prospectEmail.updateMany({
        where: { prospectId: row.prospectId },
        data: { isPrimary: false },
      });
      await recordVerification({
        tx,
        prospectEmailId: row.id,
        email: row.email,
        stage: "PROVIDER",
        provider: "manual",
        result: "CONFIRMED",
        requestedById: session.id,
        costCredits: 0,
      });
      await tx.prospectEmail.update({
        where: { id: row.id },
        data: {
          source: "CONFIRMED",
          provenance: "CONFIRMED",
          isPrimary: true,
          verifiedAt: new Date(),
          status: "CONFIRMED",
        },
      });
      await tx.activity.create({
        data: {
          prospectId: row.prospectId,
          userId: session.id,
          type: ActivityType.EMAIL_CONFIRMED,
          occurredAt: new Date(),
          body: `Confirmed email ${row.email}`,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: session.id,
          entityType: "ProspectEmail",
          entityId: row.id,
          action: "EMAIL_CONFIRMED",
          oldValues: { status: row.status, source: row.source },
          newValues: { status: "CONFIRMED", source: "CONFIRMED" },
        },
      });
      return;
    }

    const nextStatus: ProspectEmailStatus =
      action === "bounced" ? "BOUNCED" : "INVALID";

    await recordVerification({
      tx,
      prospectEmailId: row.id,
      email: row.email,
      stage: "PROVIDER",
      provider: "manual",
      result: nextStatus,
      requestedById: session.id,
      costCredits: 0,
    });

    await tx.auditLog.create({
      data: {
        userId: session.id,
        entityType: "ProspectEmail",
        entityId: row.id,
        action: action === "bounced" ? "EMAIL_BOUNCED" : "EMAIL_MARK_WRONG",
        oldValues: { status: row.status },
        newValues: { status: nextStatus },
      },
    });
  });

  if (
    orgId &&
    (action === "confirm" || action === "bounced" || action === "wrong")
  ) {
    await learnPatternsForOrgDebounced(
      orgId,
      action === "confirm" ? "CONFIRM" : "IMPORT",
    );
  }

  return { ok: true };
}
