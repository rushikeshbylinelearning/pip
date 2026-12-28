import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { normalizeEmail, normalizeName } from "@/lib/normalize";
import type {
  ConflictField,
  ImportConflictRules,
  NormalizedProspectRow,
  RowConflict,
} from "./types";
import { DEFAULT_CONFLICT_RULES } from "./types";

function normCompare(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? "").trim().toLowerCase();
  const y = (b ?? "").trim().toLowerCase();
  return x === y;
}

export function computeRowConflicts(
  incoming: NormalizedProspectRow,
  existing: {
    firstName: string;
    lastName: string;
    title: string | null;
    schoolName: string | null;
    seniority: string | null;
    city: string | null;
    address: string | null;
    visitType: string | null;
    detail1: string | null;
    detail2: string | null;
    linkedinUrl: string | null;
    location: string | null;
    country: string | null;
    notes: string | null;
    organization?: { name: string } | null;
    emails: { email: string; isPrimary: boolean }[];
  },
): RowConflict[] {
  const conflicts: RowConflict[] = [];
  const primaryEmail =
    existing.emails.find((e) => e.isPrimary)?.email ??
    existing.emails[0]?.email ??
    "";

  const pairs: [ConflictField, string | undefined, string][] = [
    ["firstName", incoming.firstName, existing.firstName],
    ["lastName", incoming.lastName, existing.lastName],
    ["title", incoming.title, existing.title ?? ""],
    [
      "organization",
      incoming.organization,
      existing.organization?.name ?? "",
    ],
    ["email", incoming.email, primaryEmail],
    ["linkedinUrl", incoming.linkedinUrl, existing.linkedinUrl ?? ""],
    ["location", incoming.location, existing.location ?? ""],
    ["country", incoming.country, existing.country ?? ""],
    ["notes", incoming.notes, existing.notes ?? ""],
    ["schoolName", incoming.schoolName, existing.schoolName ?? ""],
    ["seniority", incoming.seniority, existing.seniority ?? ""],
    ["city", incoming.city, existing.city ?? ""],
    ["address", incoming.address, existing.address ?? ""],
    ["visitType", incoming.visitType, existing.visitType ?? ""],
    ["detail1", incoming.detail1, existing.detail1 ?? ""],
    ["detail2", incoming.detail2, existing.detail2 ?? ""],
  ];

  for (const [field, inc, ex] of pairs) {
    const incomingVal = (inc ?? "").trim();
    const existingVal = (ex ?? "").trim();
    if (!incomingVal || !existingVal) continue;
    if (field === "email") {
      if (normCompare(normalizeEmail(incomingVal), normalizeEmail(existingVal)))
        continue;
    } else if (field === "firstName" || field === "lastName") {
      if (normCompare(normalizeName(incomingVal), normalizeName(existingVal)))
        continue;
    } else if (normCompare(incomingVal, existingVal)) {
      continue;
    }
    conflicts.push({ field, existing: existingVal, incoming: incomingVal });
  }

  return conflicts;
}

export async function computeMatchConflicts(importId: string): Promise<void> {
  const batchSize = 500;
  let cursor: bigint | undefined;

  for (;;) {
    const rows = await prisma.importStagingRow.findMany({
      where: {
        importId,
        status: "MATCH_EXISTING",
        matchProspectId: { not: null },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: "asc" },
      take: batchSize,
    });
    if (!rows.length) break;
    cursor = rows[rows.length - 1]!.id;

    const prospectIds = [...new Set(rows.map((r) => r.matchProspectId!))];
    const prospects = await prisma.prospect.findMany({
      where: { id: { in: prospectIds } },
      include: {
        organization: true,
        emails: true,
      },
    });
    const byId = new Map(prospects.map((p) => [p.id, p]));

    for (const row of rows) {
      const prospect = byId.get(row.matchProspectId!);
      if (!prospect) continue;
      const incoming = row.normalized as NormalizedProspectRow;
      const conflicts = computeRowConflicts(incoming, prospect);
      await prisma.importStagingRow.update({
        where: { id: row.id },
        data: {
          conflicts: conflicts.length ? conflicts : Prisma.DbNull,
        },
      });
    }
  }
}

export function resolveFieldValue(
  field: ConflictField,
  existing: string,
  incoming: string,
  rules: ImportConflictRules,
  rowResolution?: Partial<Record<ConflictField, "existing" | "incoming">>,
): string {
  const rowPick = rowResolution?.[field];
  if (rowPick === "existing") return existing;
  if (rowPick === "incoming") return incoming;

  const rule = rules[field] ?? DEFAULT_CONFLICT_RULES[field] ?? "keep_existing";
  if (rule === "use_incoming") return incoming;
  if (rule === "incoming_if_empty") return existing || incoming;
  return existing;
}