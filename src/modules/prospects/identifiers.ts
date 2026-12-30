import { prisma, type DbTransactionClient } from "@/lib/db";
import { normalizeEmail, normalizeLinkedin } from "@/lib/normalize";
import type { ProspectIdentifierType } from "@prisma/client";
import {
  computeDedupKey,
  normalizeFullNameForDedup,
} from "./name-dedup";

type Tx = DbTransactionClient;

export async function upsertProspectIdentifier(
  tx: Tx,
  input: {
    prospectId: string;
    type: ProspectIdentifierType;
    value: string;
    normalizedValue: string;
    source?: string;
  },
): Promise<void> {
  await tx.prospectIdentifier.upsert({
    where: {
      type_normalizedValue: {
        type: input.type,
        normalizedValue: input.normalizedValue,
      },
    },
    create: {
      prospectId: input.prospectId,
      type: input.type,
      value: input.value,
      normalizedValue: input.normalizedValue,
      source: input.source,
    },
    update: {
      prospectId: input.prospectId,
      value: input.value,
      source: input.source,
    },
  });
}

export async function syncProspectDedupFields(
  tx: Tx,
  prospectId: string,
  first: string,
  last: string,
): Promise<void> {
  await tx.prospect.update({
    where: { id: prospectId },
    data: {
      normalizedFullName: normalizeFullNameForDedup(first, last),
      dedupKey: computeDedupKey(first, last),
    },
  });
}

export async function findProspectIdByIdentifier(
  type: ProspectIdentifierType,
  normalizedValue: string,
): Promise<string | null> {
  const row = await prisma.prospectIdentifier.findUnique({
    where: { type_normalizedValue: { type, normalizedValue } },
    select: { prospectId: true },
  });
  return row?.prospectId ?? null;
}

/** Legacy rows may have normalizedLinkedin on Prospect without a ProspectIdentifier row. */
export async function findProspectIdByNormalizedLinkedin(
  db: Tx | typeof prisma,
  normalizedLinkedin: string,
): Promise<string | null> {
  const row = await db.prospect.findFirst({
    where: {
      normalizedLinkedin,
      deletedAt: null,
      mergedIntoId: null,
    },
    select: { id: true },
  });
  return row?.id ?? null;
}

export async function resolveProspectIdByLinkedin(
  db: Tx | typeof prisma,
  normalizedLinkedin: string,
): Promise<string | null> {
  const viaIdentifier = await findProspectIdByIdentifier(
    "LINKEDIN",
    normalizedLinkedin,
  );
  if (viaIdentifier) return viaIdentifier;
  return findProspectIdByNormalizedLinkedin(db, normalizedLinkedin);
}

export async function registerProspectIdentifiersFromRow(
  tx: Tx,
  prospectId: string,
  input: {
    email?: string | null;
    linkedinUrl?: string | null;
    source?: string;
  },
): Promise<void> {
  if (input.email) {
    const norm = normalizeEmail(input.email);
    await upsertProspectIdentifier(tx, {
      prospectId,
      type: "EMAIL",
      value: input.email,
      normalizedValue: norm,
      source: input.source,
    });
  }
  if (input.linkedinUrl) {
    const norm = normalizeLinkedin(input.linkedinUrl);
    if (norm) {
      await upsertProspectIdentifier(tx, {
        prospectId,
        type: "LINKEDIN",
        value: input.linkedinUrl,
        normalizedValue: norm,
        source: input.source,
      });
    }
  }
}

export async function backfillIdentifiersBatch(
  afterId: string | null,
  take = 500,
): Promise<{ processed: number; lastId: string | null }> {
  const prospects = await prisma.prospect.findMany({
    where: {
      mergedIntoId: null,
      deletedAt: null,
      ...(afterId ? { id: { gt: afterId } } : {}),
    },
    orderBy: { id: "asc" },
    take,
    select: {
      id: true,
      linkedinUrl: true,
      normalizedLinkedin: true,
      normalizedFirst: true,
      normalizedLast: true,
      emails: { select: { email: true, normalizedEmail: true } },
    },
  });

  for (const p of prospects) {
    await prisma.$transaction(async (tx) => {
      await syncProspectDedupFields(tx, p.id, p.normalizedFirst, p.normalizedLast);
      if (p.normalizedLinkedin && p.linkedinUrl) {
        await upsertProspectIdentifier(tx, {
          prospectId: p.id,
          type: "LINKEDIN",
          value: p.linkedinUrl,
          normalizedValue: p.normalizedLinkedin,
          source: "backfill",
        });
      }
      for (const e of p.emails) {
        await upsertProspectIdentifier(tx, {
          prospectId: p.id,
          type: "EMAIL",
          value: e.email,
          normalizedValue: e.normalizedEmail,
          source: "backfill",
        });
      }
    });
  }

  return {
    processed: prospects.length,
    lastId: prospects.length ? prospects[prospects.length - 1]!.id : afterId,
  };
}