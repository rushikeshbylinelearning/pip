import type { DbTransactionClient } from "@/lib/db";
import { normalizeOrgName } from "@/lib/normalize";

type Tx = DbTransactionClient;

export async function ensureAlias(
  tx: Tx,
  organizationId: string,
  name: string,
  importId?: string,
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  const normalizedName = normalizeOrgName(trimmed);
  if (!normalizedName) return;
  await tx.organizationAlias.upsert({
    where: {
      organizationId_normalizedName: { organizationId, normalizedName },
    },
    create: {
      organizationId,
      name: trimmed,
      normalizedName,
      source: "IMPORT",
      importId,
    },
    update: importId ? { importId } : {},
  });
}