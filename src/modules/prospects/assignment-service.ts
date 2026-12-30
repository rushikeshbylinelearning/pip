import type { DbTransactionClient } from "@/lib/db";
import type { AssignmentReason } from "@prisma/client";

type Tx = DbTransactionClient;

/** Close open assignment row(s) and open a new one. Call inside the same transaction as `assignedToId` update. */
export async function recordProspectAssignment(
  tx: Tx,
  input: {
    prospectId: string;
    assignedToId: string | null;
    assignedById: string;
    reason: AssignmentReason;
    at?: Date;
  },
): Promise<void> {
  const at = input.at ?? new Date();
  await tx.prospectAssignment.updateMany({
    where: { prospectId: input.prospectId, endedAt: null },
    data: { endedAt: at },
  });
  await tx.prospectAssignment.create({
    data: {
      prospectId: input.prospectId,
      assignedToId: input.assignedToId,
      assignedById: input.assignedById,
      reason: input.reason,
      startedAt: at,
    },
  });
}

export async function countOpenAssignmentsForProspect(
  prospectId: string,
): Promise<number> {
  const { prisma } = await import("@/lib/db");
  return prisma.prospectAssignment.count({
    where: { prospectId, endedAt: null },
  });
}