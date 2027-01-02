import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { prospectVisibilityWhere } from "./service";
import { pairIds } from "./dedup";
import { registerProspectIdentifiersFromRow, syncProspectDedupFields } from "./identifiers";
import { activeProspectWhere } from "./active-prospect";
import type { Prisma, ProspectEmailStatus } from "@prisma/client";

const EMAIL_RANK: Record<ProspectEmailStatus, number> = {
  CONFIRMED: 10,
  VALID: 9,
  LIKELY: 8,
  UNVERIFIED: 7,
  ACCEPT_ALL: 6,
  WEBMAIL: 5,
  ROLE: 4,
  UNKNOWN: 3,
  DISPOSABLE: 2,
  INVALID: 1,
  BOUNCED: 0,
};

export type MergeFieldChoices = Record<string, "survivor" | "merged">;

export type MergeInput = {
  survivorId: string;
  mergedIds: string[];
  fieldChoices: MergeFieldChoices;
  versions: Record<string, number>;
};

export async function assertCanAccessProspects(
  session: SessionUser,
  ids: string[],
): Promise<boolean> {
  const visibility = await prospectVisibilityWhere(session);
  const count = await prisma.prospect.count({
    where: { id: { in: ids }, ...activeProspectWhere, ...visibility },
  });
  return count === ids.length;
}

export async function mergeProspects(
  session: SessionUser,
  input: MergeInput,
): Promise<
  | { ok: true; mergeLogIds: string[] }
  | { ok: false; error: "FORBIDDEN" | "NOT_FOUND" | "VERSION_CONFLICT" }
> {
  const allIds = [input.survivorId, ...input.mergedIds];
  if (!(await assertCanAccessProspects(session, allIds))) {
    return { ok: false, error: "FORBIDDEN" };
  }

  const mergeLogIds: string[] = [];

  for (const mergedId of input.mergedIds) {
    if (mergedId === input.survivorId) continue;
    const expectedVersion = input.versions[input.survivorId];
    const result = await mergePair(
      session,
      input.survivorId,
      mergedId,
      input.fieldChoices,
      expectedVersion,
    );
    if (!result.ok) return result;
    mergeLogIds.push(result.mergeLogId);
  }

  return { ok: true, mergeLogIds };
}

async function mergePair(
  session: SessionUser,
  survivorId: string,
  mergedId: string,
  fieldChoices: MergeFieldChoices,
  survivorVersion: number,
): Promise<
  | { ok: true; mergeLogId: string }
  | { ok: false; error: "NOT_FOUND" | "VERSION_CONFLICT" | "FORBIDDEN" }
> {
  return prisma.$transaction(async (tx) => {
    const survivor = await tx.prospect.findFirst({
      where: { id: survivorId, ...activeProspectWhere },
      include: { emails: true, organization: true },
    });
    const merged = await tx.prospect.findFirst({
      where: { id: mergedId, ...activeProspectWhere },
      include: {
        emails: true,
        organization: true,
        activities: true,
        campaignProspects: true,
      },
    });
    if (!survivor || !merged) return { ok: false, error: "NOT_FOUND" as const };
    if (survivor.version !== survivorVersion) {
      return { ok: false, error: "VERSION_CONFLICT" as const };
    }

    const movedRecords: Record<string, string[]> = {
      emailIds: [],
      activityIds: [],
      campaignProspectKeys: [],
      identifierIds: [],
    };

    const snapshotBefore = {
      survivor: survivor,
      merged: merged,
    };

    const pick = <T>(field: string, surv: T, merg: T): T =>
      fieldChoices[field] === "merged" ? merg : surv;

    const mergedCustom = (merged.customFields ?? {}) as Record<string, unknown>;
    const survivorCustom = (survivor.customFields ?? {}) as Record<string, unknown>;
    const customFields: Record<string, unknown> = { ...survivorCustom };
    for (const [k, v] of Object.entries(mergedCustom)) {
      if (fieldChoices[`custom:${k}`] === "merged") customFields[k] = v;
      else if (!(k in customFields)) customFields[k] = v;
      else customFields[`merged_${k}`] = v;
    }

    const sources = mergeSourcesArray(survivor.sources, merged);
    const mergedRaw =
      merged.raw && typeof merged.raw === "object"
        ? { merged_snapshot: merged.raw }
        : {};

    await tx.prospect.update({
      where: { id: survivorId },
      data: {
        firstName: pick("firstName", survivor.firstName, merged.firstName),
        lastName: pick("lastName", survivor.lastName, merged.lastName),
        fullName: pick("fullName", survivor.fullName, merged.fullName),
        normalizedFirst: pick(
          "normalizedFirst",
          survivor.normalizedFirst,
          merged.normalizedFirst,
        ),
        normalizedLast: pick(
          "normalizedLast",
          survivor.normalizedLast,
          merged.normalizedLast,
        ),
        title: pick("title", survivor.title, merged.title),
        organizationId: pick(
          "organizationId",
          survivor.organizationId,
          merged.organizationId,
        ),
        location: pick("location", survivor.location, merged.location),
        city: pick("city", survivor.city, merged.city),
        country: pick("country", survivor.country, merged.country),
        notes: pick("notes", survivor.notes, merged.notes),
        linkedinUrl: pick("linkedinUrl", survivor.linkedinUrl, merged.linkedinUrl),
        normalizedLinkedin: pick(
          "normalizedLinkedin",
          survivor.normalizedLinkedin,
          merged.normalizedLinkedin,
        ),
        status: pick("status", survivor.status, merged.status),
        customFields: customFields as Prisma.InputJsonValue,
        raw: {
          ...((survivor.raw as object) ?? {}),
          ...mergedRaw,
        } as Prisma.InputJsonValue,
        sources: sources as Prisma.InputJsonValue,
        version: { increment: 1 },
        updatedAt: new Date(),
      },
    });

    const survivorEmails = await tx.prospectEmail.findMany({
      where: { prospectId: survivorId },
    });
    const byNorm = new Map(survivorEmails.map((e) => [e.normalizedEmail, e]));

    for (const email of merged.emails) {
      const existing = byNorm.get(email.normalizedEmail);
      if (!existing) {
        await tx.prospectEmail.update({
          where: { id: email.id },
          data: { prospectId: survivorId },
        });
        movedRecords.emailIds.push(email.id);
        byNorm.set(email.normalizedEmail, { ...email, prospectId: survivorId });
      } else if (EMAIL_RANK[email.status] > EMAIL_RANK[existing.status]) {
        await tx.prospectEmail.delete({ where: { id: existing.id } });
        await tx.prospectEmail.update({
          where: { id: email.id },
          data: { prospectId: survivorId, isPrimary: existing.isPrimary },
        });
        movedRecords.emailIds.push(email.id);
      }
    }

    const ids = await tx.prospectIdentifier.findMany({
      where: { prospectId: mergedId },
    });
    for (const ident of ids) {
      const clash = await tx.prospectIdentifier.findUnique({
        where: {
          type_normalizedValue: {
            type: ident.type,
            normalizedValue: ident.normalizedValue,
          },
        },
      });
      if (!clash || clash.prospectId === survivorId) {
        await tx.prospectIdentifier.update({
          where: { id: ident.id },
          data: { prospectId: survivorId, source: ident.source ?? "merge" },
        });
        movedRecords.identifierIds.push(ident.id);
      }
    }

    for (const act of merged.activities) {
      await tx.activity.update({
        where: { id: act.id },
        data: { prospectId: survivorId },
      });
      movedRecords.activityIds.push(act.id);
    }

    for (const cp of merged.campaignProspects) {
      const exists = await tx.campaignProspect.findUnique({
        where: {
          campaignId_prospectId: {
            campaignId: cp.campaignId,
            prospectId: survivorId,
          },
        },
      });
      if (!exists) {
        await tx.campaignProspect.update({
          where: {
            campaignId_prospectId: {
              campaignId: cp.campaignId,
              prospectId: mergedId,
            },
          },
          data: { prospectId: survivorId },
        });
        movedRecords.campaignProspectKeys.push(`${cp.campaignId}:${mergedId}`);
      } else {
        await tx.campaignProspect.delete({
          where: {
            campaignId_prospectId: {
              campaignId: cp.campaignId,
              prospectId: mergedId,
            },
          },
        });
      }
    }

    const now = new Date();
    await tx.prospect.update({
      where: { id: mergedId },
      data: {
        mergedInto: { connect: { id: survivorId } },
        mergedAt: now,
        version: { increment: 1 },
      },
    });

    const pair = pairIds(survivorId, mergedId);
    await tx.duplicateCandidate.updateMany({
      where: {
        prospectAId: pair.prospectAId,
        prospectBId: pair.prospectBId,
        status: "OPEN",
      },
      data: {
        status: "MERGED",
        reviewedById: session.id,
        reviewedAt: now,
      },
    });

    const log = await tx.mergeLog.create({
      data: {
        survivorId,
        mergedId,
        fieldChoices,
        movedRecords,
        snapshotBefore,
        mergedById: session.id,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: session.id,
        entityType: "Prospect",
        entityId: survivorId,
        action: "MERGE",
        oldValues: { mergedId },
        newValues: { mergeLogId: log.id },
      },
    });

    await tx.activity.create({
      data: {
        prospectId: survivorId,
        userId: session.id,
        type: "MERGED",
        subject: `Merged with ${merged.fullName}`,
        body: `Record ${merged.id} merged into ${survivor.fullName}`,
        occurredAt: now,
      },
    });

    const updated = await tx.prospect.findUnique({
      where: { id: survivorId },
      include: { emails: { orderBy: { isPrimary: "desc" }, take: 1 } },
    });
    if (updated) {
      await syncProspectDedupFields(
        tx,
        survivorId,
        updated.normalizedFirst,
        updated.normalizedLast,
      );
      await registerProspectIdentifiersFromRow(tx, survivorId, {
        email: updated.emails[0]?.email ?? null,
        linkedinUrl: updated.linkedinUrl,
        source: "merge",
      });
    }

    return { ok: true as const, mergeLogId: log.id };
  });
}

function mergeSourcesArray(
  existing: Prisma.JsonValue | null,
  merged: { sourceFile: string | null; sourceSheet: string | null; sourceRow: number | null },
): unknown[] {
  const arr = Array.isArray(existing) ? [...existing] : [];
  if (merged.sourceFile || merged.sourceSheet || merged.sourceRow != null) {
    arr.push({
      sourceFile: merged.sourceFile,
      sourceSheet: merged.sourceSheet,
      sourceRow: merged.sourceRow,
    });
  }
  return arr;
}

export async function unmerge(
  session: SessionUser,
  mergeLogId: string,
): Promise<
  | { ok: true }
  | { ok: false; error: "FORBIDDEN" | "NOT_FOUND" | "ALREADY_UNDONE" }
> {
  const { can } = await import("@/lib/access");
  const { PERMISSIONS } = await import("@/lib/permissions");
  if (!(await can(session, PERMISSIONS.MERGES_UNDO))) {
    return { ok: false, error: "FORBIDDEN" };
  }

  return prisma.$transaction(async (tx) => {
    const log = await tx.mergeLog.findUnique({ where: { id: mergeLogId } });
    if (!log) return { ok: false, error: "NOT_FOUND" as const };
    if (log.undoneAt) return { ok: false, error: "ALREADY_UNDONE" as const };

    const snap = log.snapshotBefore as {
      merged: Record<string, unknown>;
      survivor: Record<string, unknown>;
    };

    const m = snap.merged as Record<string, unknown>;
    const restoreData: Prisma.ProspectUpdateInput = {
      mergedInto: { disconnect: true },
      mergedAt: null,
      firstName: String(m.firstName ?? ""),
      lastName: String(m.lastName ?? ""),
      fullName: String(m.fullName ?? ""),
      normalizedFirst: String(m.normalizedFirst ?? ""),
      normalizedLast: String(m.normalizedLast ?? ""),
      title: (m.title as string | null) ?? null,
      organization:
        typeof m.organizationId === "string"
          ? { connect: { id: m.organizationId } }
          : { disconnect: true },
      status: m.status as Prisma.ProspectUpdateInput["status"],
      notes: (m.notes as string | null) ?? null,
      linkedinUrl: (m.linkedinUrl as string | null) ?? null,
      normalizedLinkedin: (m.normalizedLinkedin as string | null) ?? null,
      customFields: (m.customFields ?? {}) as Prisma.InputJsonValue,
      version: { increment: 1 },
    };

    await tx.prospect.update({
      where: { id: log.mergedId },
      data: restoreData,
    });

    const moved = log.movedRecords as Record<string, string[]>;
    for (const emailId of moved.emailIds ?? []) {
      await tx.prospectEmail.updateMany({
        where: { id: emailId },
        data: { prospectId: log.mergedId },
      });
    }
    for (const activityId of moved.activityIds ?? []) {
      await tx.activity.updateMany({
        where: { id: activityId },
        data: { prospectId: log.mergedId },
      });
    }
    for (const identId of moved.identifierIds ?? []) {
      await tx.prospectIdentifier.updateMany({
        where: { id: identId },
        data: { prospectId: log.mergedId },
      });
    }

    await tx.mergeLog.update({
      where: { id: mergeLogId },
      data: { undoneAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        userId: session.id,
        entityType: "Prospect",
        entityId: log.survivorId,
        action: "UNMERGE",
        oldValues: { mergeLogId },
        newValues: { mergedId: log.mergedId },
      },
    });

    return { ok: true as const };
  });
}