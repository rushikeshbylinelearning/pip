import { prisma } from "@/lib/db";
import type { Import, ImportFile } from "@prisma/client";
import { formatImportStageLabel } from "@/lib/import-progress";

const COMMITABLE = ["NEW", "MATCH_EXISTING"] as const;

export type ImportLiveProgress = {
  phase:
    | "uploading"
    | "analyzing"
    | "validating"
    | "importing"
    | "paused"
    | "mapping"
    | "review"
    | "completed"
    | "other";
  headline: string;
  detail: string;
  saved: number;
  total: number;
  remaining: number;
  percent: number;
  rowsPerSecond: number | null;
  etaSeconds: number | null;
  /** Upload only */
  uploadPercent: number | null;
  chunksReceived: number | null;
  chunksTotal: number | null;
  bytesLoaded: number | null;
  bytesTotal: number | null;
};

function parseRateFromStage(stage: string | null | undefined): number | null {
  if (!stage) return null;
  const m = stage.match(/(\d+(?:\.\d+)?)\s*rows?\/s/i);
  if (m) return parseFloat(m[1]!);
  const legacy = stage.match(/^commit:(\d+(?:\.\d+)?)\/s$/);
  if (legacy) return parseFloat(legacy[1]!);
  return null;
}

function etaSeconds(remaining: number, rate: number | null): number | null {
  if (!rate || rate <= 0 || remaining <= 0) return null;
  return Math.ceil(remaining / rate);
}

function pct(saved: number, total: number): number {
  if (total <= 0) return saved > 0 ? 100 : 0;
  return Math.min(100, Math.round((Math.min(saved, total) / total) * 100));
}

function uploadStats(files: Pick<ImportFile, "sizeBytes" | "receivedChunks" | "totalChunks">[]) {
  let chunksReceived = 0;
  let chunksTotal = 0;
  let bytesTotal = 0;
  for (const f of files) {
    chunksReceived += f.receivedChunks?.length ?? 0;
    chunksTotal += f.totalChunks ?? 0;
    bytesTotal += Number(f.sizeBytes ?? 0);
  }
  const bytesLoaded =
    chunksTotal > 0 && bytesTotal > 0
      ? Math.round((chunksReceived / chunksTotal) * bytesTotal)
      : 0;
  const uploadPercent =
    chunksTotal > 0 ? Math.min(100, Math.round((chunksReceived / chunksTotal) * 100)) : null;
  return { chunksReceived, chunksTotal, bytesLoaded, bytesTotal, uploadPercent };
}

export async function computeImportLiveProgress(
  imp: Pick<
    Import,
  "id" | "status" | "currentStage" | "processedRows" | "totalRows" | "stageStartedAt"
  >,
  files: Pick<ImportFile, "sizeBytes" | "receivedChunks" | "totalChunks" | "status">[],
): Promise<ImportLiveProgress> {
  const status = imp.status;
  const stage = imp.currentStage;
  const rate = parseRateFromStage(stage);
  const upload = uploadStats(files);

  const headline = formatImportStageLabel(status, stage);

  if (status === "IMPORTING" || status === "PAUSED") {
    const [saved, remaining] = await Promise.all([
      prisma.importStagingRow.count({
        where: {
          importId: imp.id,
          committed: true,
          status: { in: [...COMMITABLE] },
        },
      }),
      prisma.importStagingRow.count({
        where: {
          importId: imp.id,
          committed: false,
          status: { in: [...COMMITABLE] },
        },
      }),
    ]);
    const total = saved + remaining;
    const left = remaining;
    const detail =
      total > 0
        ? `${saved.toLocaleString()} prospects saved · ${left.toLocaleString()} remaining · ${total.toLocaleString()} total to import`
        : "Preparing import…";

    return {
      phase: status === "PAUSED" ? "paused" : "importing",
      headline,
      detail,
      saved,
      total,
      remaining: left,
      percent: pct(saved, total),
      rowsPerSecond: rate,
      etaSeconds: etaSeconds(left, rate),
      uploadPercent: null,
      chunksReceived: null,
      chunksTotal: null,
      bytesLoaded: null,
      bytesTotal: null,
    };
  }

  if (status === "VALIDATING") {
    const staged = await prisma.importStagingRow.count({
      where: { importId: imp.id },
    });
    const saved = Math.max(staged, imp.processedRows);
    const total = Math.max(imp.totalRows, saved);
    const remaining = Math.max(0, total - saved);
    return {
      phase: "validating",
      headline,
      detail: `${saved.toLocaleString()} rows staged · ${remaining.toLocaleString()} left to validate · ${total.toLocaleString()} in file`,
      saved,
      total,
      remaining,
      percent: pct(saved, total),
      rowsPerSecond: null,
      etaSeconds: null,
      uploadPercent: null,
      chunksReceived: null,
      chunksTotal: null,
      bytesLoaded: null,
      bytesTotal: null,
    };
  }

  if (status === "ANALYZING" || status === "UPLOADING") {
    const saved = imp.processedRows;
    const total = imp.totalRows;
    const remaining = Math.max(0, total - saved);
    const phase = status === "UPLOADING" ? "uploading" : "analyzing";
    let detail: string;
    if (status === "UPLOADING" && upload.chunksTotal > 0) {
      detail = `${upload.chunksReceived.toLocaleString()} / ${upload.chunksTotal.toLocaleString()} chunks uploaded`;
      if (upload.bytesTotal > 0) {
        detail += ` · ${formatBytes(upload.bytesLoaded)} / ${formatBytes(upload.bytesTotal)}`;
      }
    } else {
      detail =
        total > 0
          ? `${saved.toLocaleString()} / ${total.toLocaleString()} rows scanned`
          : `${saved.toLocaleString()} rows scanned so far`;
    }

    return {
      phase,
      headline,
      detail,
      saved,
      total: total || saved,
      remaining,
      percent: upload.uploadPercent ?? pct(saved, total),
      rowsPerSecond: null,
      etaSeconds: null,
      uploadPercent: upload.uploadPercent,
      chunksReceived: upload.chunksReceived,
      chunksTotal: upload.chunksTotal,
      bytesLoaded: upload.bytesLoaded,
      bytesTotal: upload.bytesTotal,
    };
  }

  return {
    phase: status === "COMPLETED" ? "completed" : "other",
    headline,
    detail: "",
    saved: imp.processedRows,
    total: imp.totalRows,
    remaining: 0,
    percent: pct(imp.processedRows, imp.totalRows),
    rowsPerSecond: null,
    etaSeconds: null,
    uploadPercent: null,
    chunksReceived: null,
    chunksTotal: null,
    bytesLoaded: null,
    bytesTotal: null,
  };
}

function formatBytes(n: number): string {
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}