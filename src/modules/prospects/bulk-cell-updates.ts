import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ProspectStatus } from "@prisma/client";
import type { BulkCellUpdate } from "./grid-types";
import { prospectVisibilityWhere } from "./service";

const EDITABLE = new Set([
  "title",
  "status",
  "firstName",
  "lastName",
  "location",
  "notes",
  "seniority",
]);

const STATUSES = new Set<string>(Object.values(ProspectStatus));

export async function runBulkCellUpdates(
  session: SessionUser,
  updates: BulkCellUpdate[],
): Promise<{
  updated: number;
  skipped: { id: string; field: string; reason: string }[];
}> {
  const visibilityWhere = await prospectVisibilityWhere(session);
  const skipped: { id: string; field: string; reason: string }[] = [];
  let updated = 0;

  return prisma.$transaction(async (tx) => {
    for (const u of updates.slice(0, 500)) {
      if (!EDITABLE.has(u.field)) {
        skipped.push({ id: u.id, field: u.field, reason: "Field not editable" });
        continue;
      }
      let value = u.value;
      if (u.field === "status") {
        const s = String(value ?? "").trim();
        if (!STATUSES.has(s)) {
          skipped.push({ id: u.id, field: u.field, reason: `Invalid status: ${s}` });
          continue;
        }
        value = s;
      }
      if (u.field === "title" || u.field === "notes" || u.field === "location") {
        value = value === "" || value == null ? null : String(value);
      } else if (typeof value === "string") {
        value = value.trim();
      }

      const existing = await tx.prospect.findFirst({
        where: { id: u.id, deletedAt: null, ...visibilityWhere },
      });
      if (!existing) {
        skipped.push({ id: u.id, field: u.field, reason: "Not found" });
        continue;
      }
      if (existing.version !== u.version) {
        skipped.push({ id: u.id, field: u.field, reason: "Version conflict" });
        continue;
      }

      const oldVal = (existing as Record<string, unknown>)[u.field];
      if (oldVal === value || (oldVal == null && value === "")) {
        continue;
      }

      try {
        const next = await tx.prospect.update({
          where: { id: u.id, version: u.version },
          data: { [u.field]: value, version: { increment: 1 } } as never,
        });
        await tx.auditLog.create({
          data: {
            userId: session.id,
            entityType: "Prospect",
            entityId: u.id,
            action: "UPDATE",
            oldValues: { [u.field]: oldVal, version: existing.version } as object,
            newValues: { [u.field]: value, version: next.version } as object,
          },
        });
        updated++;
      } catch {
        skipped.push({ id: u.id, field: u.field, reason: "Version conflict" });
      }
    }
    return { updated, skipped };
  });
}