import { prisma } from "@/lib/db";
import { buildHeaderSignature } from "@/modules/prospects/import-signature";
import { normalizeHeaderLabel } from "@/modules/prospects/import";
import type { MappingChoice } from "@/modules/prospects/import";
import { randomUUID } from "node:crypto";

export type MappingGroupSummary = {
  id: string;
  headerSignature: string;
  sheetCount: number;
  fileCount: number;
  rowCount: number;
  sheetIds: string[];
  fileNames: string[];
  allMapped: boolean;
};

export function headerOverlapRatio(
  headersA: string[],
  headersB: string[],
): number {
  const a = new Set(headersA.map(normalizeHeaderLabel).filter(Boolean));
  const b = new Set(headersB.map(normalizeHeaderLabel).filter(Boolean));
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) {
    if (b.has(x)) inter++;
  }
  return inter / Math.max(a.size, b.size);
}

export async function syncSheetMappingGroups(importId: string): Promise<void> {
  const sheets = await prisma.importSheet.findMany({
    where: { file: { importId } },
    include: { file: { select: { originalName: true } } },
  });

  const bySignature = new Map<string, typeof sheets>();
  for (const sheet of sheets) {
    const headers = sheet.headers as string[];
    const sig = buildHeaderSignature(headers);
    await prisma.importSheet.update({
      where: { id: sheet.id },
      data: { headerSignature: sig },
    });
    if (sheet.mapIndividually) continue;
    const list = bySignature.get(sig) ?? [];
    list.push(sheet);
    bySignature.set(sig, list);
  }

  for (const [, groupSheets] of bySignature) {
    if (groupSheets.length < 2) {
      for (const s of groupSheets) {
        await prisma.importSheet.update({
          where: { id: s.id },
          data: { mappingGroupId: null },
        });
      }
      continue;
    }
    const groupId = randomUUID();
    for (const s of groupSheets) {
      await prisma.importSheet.update({
        where: { id: s.id },
        data: { mappingGroupId: groupId },
      });
    }
  }
}

export async function listMappingGroups(
  importId: string,
): Promise<MappingGroupSummary[]> {
  const sheets = await prisma.importSheet.findMany({
    where: { file: { importId }, included: true },
    include: { file: { select: { originalName: true } } },
  });

  const groups = new Map<string, MappingGroupSummary>();
  for (const sheet of sheets) {
    if (!sheet.mappingGroupId || sheet.mapIndividually) continue;
    const sig = sheet.headerSignature ?? buildHeaderSignature(sheet.headers as string[]);
    const g =
      groups.get(sheet.mappingGroupId) ??
      ({
        id: sheet.mappingGroupId,
        headerSignature: sig,
        sheetCount: 0,
        fileCount: 0,
        rowCount: 0,
        sheetIds: [],
        fileNames: [],
        allMapped: true,
      } satisfies MappingGroupSummary);
    g.sheetCount++;
    g.rowCount += sheet.rowCount;
    g.sheetIds.push(sheet.id);
    if (!g.fileNames.includes(sheet.file.originalName)) {
      g.fileNames.push(sheet.file.originalName);
    }
    const mapping = sheet.mapping as Record<string, MappingChoice> | null;
    if (!mapping || !Object.keys(mapping).length) g.allMapped = false;
    groups.set(sheet.mappingGroupId, g);
  }

  for (const g of groups.values()) {
    g.fileCount = g.fileNames.length;
  }

  return [...groups.values()];
}

export async function applyMappingToGroup(
  importId: string,
  groupId: string,
  data: {
    mapping: Record<string, MappingChoice>;
    mappingOptions?: object;
  },
): Promise<number> {
  const sheets = await prisma.importSheet.findMany({
    where: {
      mappingGroupId: groupId,
      mapIndividually: false,
      file: { importId },
    },
  });
  let n = 0;
  for (const sheet of sheets) {
    await prisma.importSheet.update({
      where: { id: sheet.id },
      data: {
        mapping: data.mapping,
        ...(data.mappingOptions ? { mappingOptions: data.mappingOptions } : {}),
      },
    });
    n++;
  }
  return n;
}

export function suggestSourceGroup(
  targetHeaders: string[],
  groups: MappingGroupSummary[],
  allSheets: { id: string; headers: string[]; headerSignature: string }[],
  threshold = 0.8,
): { groupId: string; ratio: number } | null {
  let best: { groupId: string; ratio: number } | null = null;
  for (const g of groups) {
    const sample = allSheets.find((s) => g.sheetIds.includes(s.id));
    if (!sample) continue;
    const ratio = headerOverlapRatio(targetHeaders, sample.headers);
    if (ratio >= threshold && (!best || ratio > best.ratio)) {
      best = { groupId: g.id, ratio };
    }
  }
  return best;
}