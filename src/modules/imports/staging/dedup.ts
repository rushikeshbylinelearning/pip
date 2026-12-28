import { normalizeLinkedin } from "@/lib/normalize";
import { prisma } from "@/lib/db";
import { mergeNormalized } from "./normalize-row";
import type { NormalizedProspectRow } from "./types";

export async function runStagingDedup(importId: string): Promise<void> {
  await markWithinImportDuplicates(importId, "normLinkedin");
  await markWithinImportDuplicates(importId, "normEmail");
  await mergeDuplicateFieldsIntoWinners(importId, "normLinkedin");
  await mergeDuplicateFieldsIntoWinners(importId, "normEmail");

  await matchExistingByIdentifier(importId);
  const { runFuzzyImportDedup } = await import("./fuzzy-import-dedup");
  await runFuzzyImportDedup(importId);

  await prisma.$executeRaw`
    UPDATE "ImportRow"
    SET status = 'NEW'::"ImportStagingRowStatus"
  WHERE "importId" = ${importId}::uuid AND status = 'VALID'::"ImportStagingRowStatus"
  `;
}

async function markWithinImportDuplicates(
  importId: string,
  column: "normEmail" | "normLinkedin",
): Promise<void> {
  if (column === "normEmail") {
    await prisma.$executeRaw`
      WITH ranked AS (
        SELECT id,
          ROW_NUMBER() OVER (
            PARTITION BY "importId", "normEmail"
            ORDER BY "rowNumber", id
          ) AS rn
        FROM "ImportRow"
        WHERE "importId" = ${importId}::uuid
          AND "normEmail" IS NOT NULL
          AND status = 'VALID'::"ImportStagingRowStatus"
      )
      UPDATE "ImportRow" r
      SET status = 'DUPLICATE_IN_IMPORT'::"ImportStagingRowStatus"
      FROM ranked
      WHERE r.id = ranked.id AND ranked.rn > 1
    `;
  } else {
    await prisma.$executeRaw`
      WITH ranked AS (
        SELECT id,
          ROW_NUMBER() OVER (
            PARTITION BY "importId", "normLinkedin"
            ORDER BY "rowNumber", id
          ) AS rn
        FROM "ImportRow"
        WHERE "importId" = ${importId}::uuid
          AND "normLinkedin" IS NOT NULL
          AND status = 'VALID'::"ImportStagingRowStatus"
      )
      UPDATE "ImportRow" r
      SET status = 'DUPLICATE_IN_IMPORT'::"ImportStagingRowStatus"
      FROM ranked
      WHERE r.id = ranked.id AND ranked.rn > 1
    `;
  }
}

async function mergeDuplicateFieldsIntoWinners(
  importId: string,
  column: "normEmail" | "normLinkedin",
): Promise<void> {
  const dups = await prisma.importStagingRow.findMany({
    where: {
      importId,
      status: "DUPLICATE_IN_IMPORT",
      ...(column === "normEmail"
        ? { normEmail: { not: null } }
        : { normLinkedin: { not: null } }),
    },
    orderBy: { rowNumber: "asc" },
  });

  const winnerCache = new Map<string, bigint>();

  for (const dup of dups) {
    const key = (column === "normEmail" ? dup.normEmail : dup.normLinkedin)!;
    let winnerId = winnerCache.get(key);
    if (!winnerId) {
      const winner = await prisma.importStagingRow.findFirst({
        where: {
          importId,
          status: "VALID",
          ...(column === "normEmail"
            ? { normEmail: key }
            : { normLinkedin: key }),
        },
        orderBy: { rowNumber: "asc" },
      });
      if (!winner) continue;
      winnerId = winner.id;
      winnerCache.set(key, winnerId);
    }

    const winner = await prisma.importStagingRow.findUnique({
      where: { id: winnerId },
    });
    if (!winner) continue;
    const merged = mergeNormalized(
      winner.normalized as NormalizedProspectRow,
      dup.normalized as NormalizedProspectRow,
    );
    await prisma.importStagingRow.update({
      where: { id: winnerId },
      data: {
        normalized: merged as object,
        normEmail: merged.email?.toLowerCase() ?? winner.normEmail,
        normLinkedin:
          (merged.linkedinUrl
            ? normalizeLinkedin(merged.linkedinUrl)
            : null) ?? winner.normLinkedin,
      },
    });
  }
}

async function matchExistingByIdentifier(importId: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "ImportRow" r
    SET
      status = 'MATCH_EXISTING'::"ImportStagingRowStatus",
      "matchProspectId" = pi."prospectId",
      "matchReason" = 'linkedin'
    FROM "ProspectIdentifier" pi
    JOIN "Prospect" p ON p.id = pi."prospectId"
    WHERE r."importId" = ${importId}::uuid
      AND r.status = 'VALID'::"ImportStagingRowStatus"
      AND r."normLinkedin" IS NOT NULL
      AND pi.type = 'LINKEDIN'::"ProspectIdentifierType"
      AND pi."normalizedValue" = r."normLinkedin"
      AND p."deletedAt" IS NULL
      AND p."mergedIntoId" IS NULL
  `;

  await prisma.$executeRaw`
    UPDATE "ImportRow" r
    SET
      status = 'MATCH_EXISTING'::"ImportStagingRowStatus",
      "matchProspectId" = p.id,
      "matchReason" = 'linkedin'
    FROM "Prospect" p
    WHERE r."importId" = ${importId}::uuid
      AND r.status = 'VALID'::"ImportStagingRowStatus"
      AND r."normLinkedin" IS NOT NULL
      AND p."normalizedLinkedin" = r."normLinkedin"
      AND p."deletedAt" IS NULL
      AND p."mergedIntoId" IS NULL
  `;

  await prisma.$executeRaw`
    UPDATE "ImportRow" r
    SET
      status = 'MATCH_EXISTING'::"ImportStagingRowStatus",
      "matchProspectId" = pi."prospectId",
      "matchReason" = 'email'
    FROM "ProspectIdentifier" pi
    JOIN "Prospect" p ON p.id = pi."prospectId"
    WHERE r."importId" = ${importId}::uuid
      AND r.status = 'VALID'::"ImportStagingRowStatus"
      AND r."normEmail" IS NOT NULL
      AND pi.type = 'EMAIL'::"ProspectIdentifierType"
      AND pi."normalizedValue" = r."normEmail"
      AND p."deletedAt" IS NULL
      AND p."mergedIntoId" IS NULL
  `;
}