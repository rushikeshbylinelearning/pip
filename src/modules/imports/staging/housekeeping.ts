import { prisma } from "@/lib/db";
import { rm } from "node:fs/promises";
import path from "node:path";
import { getStorageRoot } from "@/lib/storage";

const RETENTION_DAYS = 30;
const EXPORT_RETENTION_DAYS = 7;

async function cleanupExpiredExports(): Promise<void> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - EXPORT_RETENTION_DAYS);

  const expired = await prisma.prospectExport.findMany({
    where: { expiresAt: { lt: cutoff } },
    select: { id: true, filePath: true },
  });

  for (const exp of expired) {
    if (exp.filePath) {
      try {
        await rm(exp.filePath, { force: true });
      } catch {
        // ignore
      }
    }
    await prisma.prospectExport.delete({ where: { id: exp.id } });
  }
}

export async function runImportHousekeeping(): Promise<void> {
  const { purgeExpiredAiPrompts } = await import("@/modules/intelligence/ai/log");
  await purgeExpiredAiPrompts();
  await cleanupExpiredExports();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - RETENTION_DAYS);

  const imports = await prisma.import.findMany({
    where: {
      status: { in: ["COMPLETED", "ROLLED_BACK", "CANCELLED"] },
      completedAt: { lt: cutoff },
    },
    include: { files: true },
  });

  for (const imp of imports) {
    await prisma.importStagingRow.deleteMany({ where: { importId: imp.id } });
    for (const file of imp.files) {
      if (file.storedPath) {
        try {
          await rm(file.storedPath, { force: true });
        } catch {
          // ignore missing files
        }
      }
      const partsDir = path.join(
        getStorageRoot(),
        "uploads",
        imp.id,
        file.id,
      );
      try {
        await rm(partsDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}