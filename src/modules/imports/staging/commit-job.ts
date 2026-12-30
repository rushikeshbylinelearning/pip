import { prisma } from "@/lib/db";
import { normalizeLinkedin, normalizeName } from "@/lib/normalize";
import { enqueueLearnPatternsForImportOrganizations } from "@/modules/intelligence/learn-patterns-jobs";
import { Prisma } from "@prisma/client";
import { resolveFieldValue } from "./conflicts";
import {
  buildProspectRaw,
  clearCampaignCache,
  ensureOrganizationWithIncoming,
  linkCampaignAndActivity,
  prospectCreateFromNormalized,
} from "./import-commit-extras";
import {
  recordProspectEmailDomainEvidence,
  recomputeOrganizationDomains,
} from "@/modules/organizations/domain-service";
import {
  registerProspectIdentifiersFromRow,
  resolveProspectIdByLinkedin,
} from "@/modules/prospects/identifiers";
import type {
  ConflictField,
  ImportConflictRules,
  NormalizedProspectRow,
  RowConflict,
} from "./types";
import { DEFAULT_CONFLICT_RULES } from "./types";
import { recordProspectAssignment } from "@/modules/prospects/assignment-service";

/** Rows committed per interactive transaction (keeps each tx under Prisma's default limits). */
const COMMIT_BATCH_SIZE = 75;
/** Safety cap for heavy rows (org resolve, email, campaign link per prospect). */
const COMMIT_TX_TIMEOUT_MS = 120_000;
const COMMIT_TX_MAX_WAIT_MS = 15_000;
const THROTTLE_MS = 50;

let shutdownRequested = false;

export function requestCommitShutdown() {
  shutdownRequested = true;
}

type OrgCache = Map<string, string>;

function shouldStopImport(status: string): "pause" | "cancel" | false {
  if (status === "PAUSED") return "pause";
  if (status === "CANCELLED") return "cancel";
  return false;
}

export async function runCommitImport(importId: string): Promise<void> {
  try {
    await runCommitImportInner(importId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.import.updateMany({
      where: { id: importId, status: { in: ["IMPORTING", "PAUSED"] } },
      data: {
        status: "FAILED",
        errorMessage: message.slice(0, 2000),
        currentStage: "failed",
      },
    });
    throw error;
  }
}

async function runCommitImportInner(importId: string): Promise<void> {
  shutdownRequested = false;
  clearCampaignCache();

  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp) return;
  if (imp.status !== "IMPORTING" && imp.status !== "PAUSED") {
    return;
  }

  if (imp.type === "ORGANIZATIONS") {
    const { runCommitOrgImport } = await import(
      "@/modules/imports/org-import/commit-org-job"
    );
    await runCommitOrgImport(importId);
    return;
  }

  if (imp.status === "PAUSED") {
    await prisma.import.update({
      where: { id: importId },
      data: { status: "IMPORTING" },
    });
  }

  const rules =
    (imp.conflictRules as ImportConflictRules | null) ?? DEFAULT_CONFLICT_RULES;
  const orgCache: OrgCache = new Map();
  const affectedOrgIds = new Set<string>();
  /** LinkedIn URLs already assigned to a prospect during this commit run. */
  const linkedinProspectByNorm = new Map<string, string>();
  const started = Date.now();
  let lastId =
    (imp.checkpoint as { phase?: string; lastId?: string } | null)?.phase ===
    "commit"
      ? BigInt(
          (imp.checkpoint as { lastId: string }).lastId ?? "0",
        )
      : BigInt(0);

  const commitable = ["NEW", "MATCH_EXISTING", "POSSIBLE_DUPLICATE"] as const;

  for (;;) {
    if (shutdownRequested) {
      await saveCommitCheckpoint(importId, lastId);
      return;
    }

    const live = await prisma.import.findUnique({
      where: { id: importId },
      select: { status: true },
    });
    const stop = shouldStopImport(live?.status ?? "");
    if (stop === "cancel") {
      await saveCommitCheckpoint(importId, lastId);
      return;
    }
    if (stop === "pause") {
      await saveCommitCheckpoint(importId, lastId);
      return;
    }

    const rows = await prisma.importStagingRow.findMany({
      where: {
        importId,
        committed: false,
        status: { in: [...commitable] },
        id: { gt: lastId },
      },
      orderBy: { id: "asc" },
      take: COMMIT_BATCH_SIZE,
    });

    if (!rows.length) break;

    const fileIds = [...new Set(rows.map((r) => r.fileId))];
    const fileRows = await prisma.importFile.findMany({
      where: { id: { in: fileIds } },
      select: { id: true, originalName: true },
    });
    const sourceFileByFileId = new Map(
      fileRows.map((f) => [f.id, f.originalName] as const),
    );

    await prisma.$transaction(
      async (tx) => {
      for (const row of rows) {
        const incoming = row.normalized as NormalizedProspectRow;
        const sourceFile = sourceFileByFileId.get(row.fileId) ?? null;

        const normKey =
          row.normLinkedin ??
          (incoming.linkedinUrl
            ? normalizeLinkedin(incoming.linkedinUrl)
            : null);
        let matchProspectId =
          row.status === "MATCH_EXISTING" ? row.matchProspectId : null;
        if (row.status === "POSSIBLE_DUPLICATE") {
          const res = row.resolution as { action?: string } | null;
          if (res?.action === "skip") {
            await tx.importStagingRow.update({
              where: { id: row.id },
              data: { status: "SKIPPED", committed: true },
            });
            continue;
          }
          if (res?.action === "merge" && row.matchProspectId) {
            matchProspectId = row.matchProspectId;
          }
        }

        if (!matchProspectId && normKey) {
          const hit =
            linkedinProspectByNorm.get(normKey) ??
            (await resolveProspectIdByLinkedin(tx, normKey));
          if (hit) matchProspectId = hit;
        }

        const treatAsNew =
          row.status === "NEW" ||
          (row.status === "POSSIBLE_DUPLICATE" &&
            ((row.resolution as { action?: string } | null)?.action !== "merge"));

        if (treatAsNew && !matchProspectId) {
          const organizationId = await ensureOrganizationWithIncoming(
            tx,
            orgCache,
            incoming,
          );
          if (organizationId) affectedOrgIds.add(organizationId);

          const prospect = await tx.prospect.create({
            data: prospectCreateFromNormalized(incoming, {
              organizationId,
              importId,
              sourceFile,
              sourceSheet: row.sheetName,
              sourceRow: row.rowNumber,
              assignedToId: imp.defaultAssignedToId,
              raw: buildProspectRaw(row.raw as Record<string, unknown>, incoming),
            }),
          });

          if (imp.defaultAssignedToId) {
            await recordProspectAssignment(tx, {
              prospectId: prospect.id,
              assignedToId: imp.defaultAssignedToId,
              assignedById: imp.createdById,
              reason: "IMPORT",
            });
          }

          if (incoming.email) {
            const emailRow = await tx.prospectEmail.create({
              data: {
                prospectId: prospect.id,
                email: incoming.email,
                normalizedEmail: incoming.email.toLowerCase(),
                status: "UNVERIFIED",
                source: "IMPORTED",
                provenance: "IMPORTED",
                isPrimary: true,
                importId,
              },
            });
            if (organizationId) {
              await recordProspectEmailDomainEvidence(tx, {
                organizationId,
                prospectEmailId: emailRow.id,
                email: incoming.email,
                importId,
              });
            }
          }

          await registerProspectIdentifiersFromRow(tx, prospect.id, {
            email: incoming.email,
            linkedinUrl: incoming.linkedinUrl,
            source: `import:${importId}`,
          });

          if (normKey) {
            linkedinProspectByNorm.set(normKey, prospect.id);
          }

          await linkCampaignAndActivity(tx, {
            incoming,
            prospectId: prospect.id,
            importId,
            userId: imp.createdById,
            sourceFile,
          });
        } else if (matchProspectId) {
          const prospect = await tx.prospect.findUnique({
            where: { id: matchProspectId },
            include: { organization: true, emails: true },
          });
          if (!prospect || prospect.deletedAt || prospect.mergedIntoId) {
            await tx.importStagingRow.update({
              where: { id: row.id },
              data: { committed: true },
            });
            continue;
          }
          if (prospect.organizationId) {
            affectedOrgIds.add(prospect.organizationId);
          }

          const conflicts = (row.conflicts as RowConflict[] | null) ?? [];
          const rowResolution = (row.resolution ?? {}) as Partial<
            Record<ConflictField, "existing" | "incoming">
          >;

          const primaryEmail =
            prospect.emails.find((e) => e.isPrimary)?.email ??
            prospect.emails[0]?.email ??
            "";

          const existingByField: Record<ConflictField, string> = {
            firstName: prospect.firstName,
            lastName: prospect.lastName,
            title: prospect.title ?? "",
            organization: prospect.organization?.name ?? "",
            email: primaryEmail,
            linkedinUrl: prospect.linkedinUrl ?? "",
            location: prospect.location ?? "",
            country: prospect.country ?? "",
            notes: prospect.notes ?? "",
            schoolName: prospect.schoolName ?? "",
            seniority: prospect.seniority ?? "",
            city: prospect.city ?? "",
            address: prospect.address ?? "",
            visitType: prospect.visitType ?? "",
            detail1: prospect.detail1 ?? "",
            detail2: prospect.detail2 ?? "",
          };

          const incomingByField: Record<ConflictField, string> = {
            firstName: incoming.firstName ?? "",
            lastName: incoming.lastName ?? "",
            title: incoming.title ?? "",
            organization: incoming.organization ?? "",
            email: incoming.email ?? "",
            linkedinUrl: incoming.linkedinUrl ?? "",
            location: incoming.location ?? "",
            country: incoming.country ?? "",
            notes: incoming.notes ?? "",
            schoolName: incoming.schoolName ?? "",
            seniority: incoming.seniority ?? "",
            city: incoming.city ?? "",
            address: incoming.address ?? "",
            visitType: incoming.visitType ?? "",
            detail1: incoming.detail1 ?? "",
            detail2: incoming.detail2 ?? "",
          };

          const conflictFields = new Set(conflicts.map((c) => c.field));
          const updates: Prisma.ProspectUpdateInput = {};
          const oldValues: Record<string, unknown> = {};
          const newValues: Record<string, unknown> = { version: prospect.version + 1 };

          for (const field of Object.keys(incomingByField) as ConflictField[]) {
            const ex = existingByField[field];
            const inc = incomingByField[field];
            const value = conflictFields.has(field)
              ? resolveFieldValue(field, ex, inc, rules, rowResolution)
              : ex || inc;

            if (!value || value === ex) continue;

            oldValues[field] = ex;
            newValues[field] = value;

            switch (field) {
              case "firstName":
                updates.firstName = value;
                updates.normalizedFirst = normalizeName(value);
                break;
              case "lastName":
                updates.lastName = value;
                updates.normalizedLast = normalizeName(value);
                break;
              case "title":
                updates.title = value;
                break;
              case "linkedinUrl": {
                updates.linkedinUrl = value;
                updates.normalizedLinkedin = normalizeLinkedin(value);
                break;
              }
              case "location":
                updates.location = value;
                break;
              case "country":
                updates.country = value;
                break;
              case "notes":
                updates.notes = value;
                break;
              case "schoolName":
                updates.schoolName = value;
                break;
              case "seniority":
                updates.seniority = value;
                break;
              case "city":
                updates.city = value;
                break;
              case "address":
                updates.address = value;
                break;
              case "visitType":
                updates.visitType = value;
                break;
              case "detail1":
                updates.detail1 = value;
                break;
              case "detail2":
                updates.detail2 = value;
                break;
              case "organization": {
                const orgId = await ensureOrganizationWithIncoming(tx, orgCache, {
                  ...incoming,
                  organization: value,
                });
                if (orgId) {
                  affectedOrgIds.add(orgId);
                  updates.organization = { connect: { id: orgId } };
                }
                break;
              }
              case "email":
                break;
            }
          }

          if (Object.keys(updates).length) {
            updates.version = { increment: 1 };
            const updated = await tx.prospect.update({
              where: { id: prospect.id },
              data: updates,
            });
            await tx.auditLog.create({
              data: {
                userId: imp.createdById,
                entityType: "Prospect",
                entityId: prospect.id,
                action: "IMPORT_UPDATE",
                oldValues: { ...oldValues, version: prospect.version },
                newValues: {
                  ...newValues,
                  version: updated.version,
                },
                importId,
              },
            });
          }

          if (incoming.email) {
            const exists = prospect.emails.some(
              (e) =>
                e.normalizedEmail === incoming.email!.toLowerCase(),
            );
            if (!exists) {
              const emailRow = await tx.prospectEmail.create({
                data: {
                  prospectId: prospect.id,
                  email: incoming.email,
                  normalizedEmail: incoming.email.toLowerCase(),
                  status: "UNVERIFIED",
                  source: "IMPORTED",
                  provenance: "IMPORTED",
                  isPrimary: prospect.emails.length === 0,
                  importId,
                },
              });
              let oid = prospect.organizationId;
              if (!oid) {
                oid = await ensureOrganizationWithIncoming(tx, orgCache, incoming);
              }
              if (oid) {
                await recordProspectEmailDomainEvidence(tx, {
                  organizationId: oid,
                  prospectEmailId: emailRow.id,
                  email: incoming.email,
                  importId,
                });
              }
            }
          }

          const orgId = await ensureOrganizationWithIncoming(tx, orgCache, incoming);
          if (orgId) affectedOrgIds.add(orgId);

          await linkCampaignAndActivity(tx, {
            incoming,
            prospectId: prospect.id,
            importId,
            userId: imp.createdById,
            sourceFile,
          });
        }

        await tx.importStagingRow.update({
          where: { id: row.id },
          data: { committed: true },
        });
      }
      },
      {
        timeout: COMMIT_TX_TIMEOUT_MS,
        maxWait: COMMIT_TX_MAX_WAIT_MS,
      },
    );

    lastId = rows[rows.length - 1]!.id;
    const committed = await prisma.importStagingRow.count({
      where: {
        importId,
        committed: true,
        status: { in: ["NEW", "MATCH_EXISTING"] },
      },
    });
    const elapsed = (Date.now() - started) / 1000;
    const rate = elapsed > 0 ? committed / elapsed : 0;
    const rateLabel = rate > 0 ? `${rate.toFixed(1)} rows/s` : "";
    await prisma.import.update({
      where: { id: importId },
      data: {
        processedRows: committed,
        currentStage: rateLabel ? `importing:${rateLabel}` : "importing",
        checkpoint: {
          phase: "commit",
          lastId: lastId.toString(),
        } as object,
      },
    });

    await new Promise((r) => setTimeout(r, THROTTLE_MS));
  }

  const finalStatus = await prisma.import.findUnique({
    where: { id: importId },
    select: { status: true },
  });
  if (finalStatus?.status !== "CANCELLED") {
    await prisma.import.update({
      where: { id: importId },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        currentStage: "done",
        checkpoint: Prisma.DbNull,
      },
    });
  }

  for (const orgId of affectedOrgIds) {
    await recomputeOrganizationDomains(orgId);
  }
  await enqueueLearnPatternsForImportOrganizations(affectedOrgIds);

  const impRow = await prisma.import.findUnique({
    where: { id: importId },
    select: { enrichAfterImport: true, createdById: true },
  });
  if (impRow?.enrichAfterImport) {
    const { startEnrichProspectsJob } = await import(
      "@/modules/intelligence/enrich-job"
    );
    const user = await prisma.user.findUnique({
      where: { id: impRow.createdById },
      select: { id: true, email: true, name: true, role: true },
    });
    const withoutEmail = await prisma.prospect.findMany({
      where: { importId, deletedAt: null, emails: { none: {} } },
      select: { id: true },
      take: 50_000,
    });
    if (user && withoutEmail.length) {
      await startEnrichProspectsJob(
        { id: user.id, email: user.email, name: user.name, role: user.role },
        { prospectIds: withoutEmail.map((p) => p.id), total: withoutEmail.length },
      );
    }
  }
}

async function saveCommitCheckpoint(importId: string, lastId: bigint) {
  await prisma.import.update({
    where: { id: importId },
    data: {
      checkpoint: { phase: "commit", lastId: lastId.toString() } as object,
    },
  });
}