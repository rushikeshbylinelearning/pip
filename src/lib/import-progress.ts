/**
 * User-facing labels for import `currentStage` values (visual only).
 */
export function formatImportStageLabel(
  status: string,
  currentStage?: string | null,
): string {
  const stage = (currentStage ?? "").trim();

  if (status === "IMPORTING" || status === "PAUSED") {
    if (stage.startsWith("importing:")) {
      const rate = stage.slice("importing:".length);
      return rate ? `Saving prospects (${rate})` : "Saving prospects to workspace…";
    }
    if (stage === "importing" || stage === "commit" || stage.startsWith("commit:")) {
      const legacyRate = stage.startsWith("commit:") ? stage.slice("commit:".length) : "";
      return legacyRate
        ? `Saving prospects (${legacyRate})`
        : "Saving prospects to workspace…";
    }
    return "Saving prospects to workspace…";
  }

  if (status === "VALIDATING") {
    if (stage.startsWith("validate:")) {
      return `Validating rows (${stage.split(":").slice(1).join(":") || "sheet"})…`;
    }
    return "Validating and staging rows…";
  }

  if (status === "ANALYZING") {
    if (stage.startsWith("analyze:")) {
      const file = stage.slice("analyze:".length);
      return file ? `Scanning ${file}…` : "Scanning file…";
    }
    return "Scanning file…";
  }

  if (status === "UPLOADING") return "Uploading file…";

  if (stage === "mapping") return "Ready to map columns";
  if (stage === "review") return "Ready for review";

  return stage || status.toLowerCase().replace(/_/g, " ");
}

export function importProgressCounts(imp: {
  status: string;
  processedRows: number;
  totalRows: number;
}): { done: number; total: number; percent: number } {
  const total = Math.max(0, imp.totalRows);
  let done = Math.max(0, imp.processedRows);
  if (total > 0) done = Math.min(done, total);
  const percent =
    total > 0 ? Math.min(100, Math.round((done / total) * 100)) : imp.status === "COMPLETED" ? 100 : 0;
  return { done, total, percent };
}