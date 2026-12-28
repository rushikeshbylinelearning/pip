import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export async function writeAuditLog(input: {
  userId: string;
  entityType: string;
  entityId: string;
  action: string;
  oldValues: Prisma.InputJsonValue;
  newValues: Prisma.InputJsonValue;
}) {
  return prisma.auditLog.create({ data: input });
}