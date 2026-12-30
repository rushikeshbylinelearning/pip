"use client";

import type { ImportDto } from "@/components/imports/import-wizard";
import { ImportLiveProgressPanel } from "@/components/imports/import-live-progress";
import { ImportUploadQueue } from "@/components/imports/upload-queue";
import {
  collectFilesFromDataTransfer,
  summarizeSkipped,
} from "@/lib/collect-dropped-files";
import { IMPORT_BATCH_MAX_ROWS_WARN } from "@/modules/imports/batch-limits";
import { takePendingFiles } from "@/lib/import-pending-file-store";
import { toast } from "@/lib/toast";
import type { QueuedUploadItem } from "@/components/imports/upload-queue";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

function formatBytes(n: number) {
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function fileStatusLabel(
  serverStatus: string,
): string {
  switch (serverStatus) {
    case "UPLOADING":
      return "Uploading";
    case "SCANNING":
      return "Scanning";
    case "EXTRACTING":
      return "Extracting zip";
    case "ANALYZING":
      return "Analyzing";
    case "ANALYZED":
      return "Ready";
    case "FAILED":
      return "Failed";
    default:
      return serverStatus;
  }
}

export function ImportBatchUpload({
  imp,
  onUpdate,
  onRefresh,
  allowAddMore,
}: {
  imp: ImportDto;
  onUpdate: (v: ImportDto) => void;
  onRefresh: () => Promise<void>;
  allowAddMore: boolean;
}) {
  const router = useRouter();
  const queueRef = useRef<ImportUploadQueue | null>(null);
  const [queueItems, setQueueItems] = useState<QueuedUploadItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [resumeBanner, setResumeBanner] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const liveRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  if (!queueRef.current) {
    queueRef.current = new ImportUploadQueue(imp.id);
  }

  useEffect(() => {
    const q = queueRef.current!;
    const unsubscribe = q.subscribe((items) => setQueueItems(items));
    return () => {
      unsubscribe();
    };
  }, [imp.id]);

  useEffect(() => {
    const need = queueRef.current!.mergeServerState(imp.files);
    if (need.length) {
      setResumeBanner(need);
    }
  }, [imp.files]);

  const batchProgress = useMemo(() => {
    const q = queueRef.current?.getBatchProgress() ?? { loaded: 0, total: 0 };
    const serverBytes = imp.files.reduce(
      (s, f) => s + Number(f.sizeBytes),
      0,
    );
    const total = Math.max(q.total, serverBytes);
    return {
      loaded: q.loaded,
      total,
      pct: total ? Math.round((q.loaded / total) * 100) : 0,
      queued: queueItems.length,
    };
  }, [queueItems, imp.files]);

  const readyCount = imp.files.filter(
    (f) => f.status === "ANALYZED" && f.sheets.length > 0,
  ).length;

  const ingestFiles = useCallback(
    async (files: File[], skippedNote: string | null) => {
      if (skippedNote) toast.info(skippedNote);
      if (!files.length) return;
      queueRef.current?.addFiles(files);
      liveRef.current?.setAttribute("data-announce", `Added ${files.length} file(s)`);
    },
    [],
  );

  useEffect(() => {
    const pending = takePendingFiles(imp.id);
    if (pending?.length) void ingestFiles(pending, null);
  }, [imp.id, ingestFiles]);

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const collected = await collectFilesFromDataTransfer(e.dataTransfer);
    await ingestFiles(collected.files, summarizeSkipped(collected.skipped));
  }

  async function continueToMapping() {
    const res = await fetch(`/api/imports/${imp.id}/continue-mapping`, {
      method: "POST",
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? "Could not continue");
      return;
    }
    const data = (await res.json()) as { import: ImportDto };
    onUpdate(data.import);
    await onRefresh();
  }

  const largeBatch =
    imp.totalRows >= IMPORT_BATCH_MAX_ROWS_WARN ||
    imp.files.reduce((s, f) => s + f.sheets.reduce((t, sh) => t + sh.rowCount, 0), 0) >=
      IMPORT_BATCH_MAX_ROWS_WARN;

  const filteredServerFiles = imp.files.filter((f) => {
    if (statusFilter === "all") return true;
    if (statusFilter === "ready") return f.status === "ANALYZED";
    if (statusFilter === "failed") return f.status === "FAILED";
    if (statusFilter === "active") return !["ANALYZED", "FAILED"].includes(f.status);
    return true;
  });

  return (
    <div className="space-y-4">
      <h2 className="text-sm font-semibold">Upload files</h2>

      <div ref={liveRef} className="sr-only" aria-live="polite" aria-atomic />

      {resumeBanner.length ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {resumeBanner.length} file(s) need to be re-selected to resume:{" "}
          {resumeBanner.join(", ")}
        </p>
      ) : null}

      {largeBatch ? (
        <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          This batch is very large — validation may take a while. You can leave this
          page; progress continues in the background.
        </p>
      ) : null}

      {imp.liveProgress ? (
        <ImportLiveProgressPanel live={imp.liveProgress} status={imp.status} />
      ) : null}

      {allowAddMore ? (
        <div
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => void onDrop(e)}
          className={`flex min-h-40 flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-8 text-center text-sm outline-none transition ${
            dragOver
              ? "border-primary bg-primary/5 ring-2 ring-primary ring-offset-2"
              : "border-border bg-muted/30 hover:bg-muted/50"
          }`}
        >
          <p className="font-medium">Drop files or folders here</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Up to 50 files · 2GB each · 10GB total · .csv, .xlsx, .xls, .zip
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
              onClick={() => fileInputRef.current?.click()}
            >
              Browse files
            </button>
            <button
              type="button"
              className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium"
              onClick={() => folderInputRef.current?.click()}
            >
              Browse folder
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            multiple
            accept=".csv,.xlsx,.xls,.zip"
            onChange={(e) => {
              const list = e.target.files;
              if (list) void ingestFiles(Array.from(list), null);
              e.target.value = "";
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            className="hidden"
            webkitdirectory=""
            multiple
            onChange={(e) => {
              const list = e.target.files;
              if (list) void ingestFiles(Array.from(list), null);
              e.target.value = "";
            }}
          />
        </div>
      ) : null}

      {batchProgress.total > 0 ? (
        <div>
          <div className="mb-1 flex justify-between text-xs text-muted-foreground">
            <span>Batch upload</span>
            <span>
              {formatBytes(batchProgress.loaded)} / {formatBytes(batchProgress.total)} (
              {batchProgress.pct}%)
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded bg-muted">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${batchProgress.pct}%` }}
            />
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1">
          Filter
          <select
            className="rounded border px-1 py-0.5"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All</option>
            <option value="active">In progress</option>
            <option value="ready">Ready</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        <button
          type="button"
          className="text-muted-foreground hover:underline"
          onClick={() => queueRef.current?.removeAllFailed()}
        >
          Remove all failed
        </button>
      </div>

      <ul className="space-y-2">
        {filteredServerFiles.map((f) => {
          const q = queueItems.find(
            (i) => i.fileId === f.id || i.file.name === f.originalName,
          );
          return (
            <li
              key={f.id}
              className="rounded-md border border-border px-3 py-2 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{f.originalName}</span>
                <span className="text-xs text-muted-foreground">
                  {formatBytes(Number(f.sizeBytes))}
                  {f.sheets.length ? ` · ${f.sheets.length} sheet(s)` : ""} ·{" "}
                  {fileStatusLabel(f.status)}
                  {q?.speed && q.status === "uploading" ? ` · ${q.speed}` : ""}
                </span>
              </div>
              {q && q.status === "uploading" ? (
                <div className="mt-2 h-1.5 overflow-hidden rounded bg-muted">
                  <div
                    className="h-full bg-primary"
                    style={{ width: `${q.progress}%` }}
                  />
                </div>
              ) : null}
              {f.errorMessage ? (
                <p className="mt-1 text-xs text-destructive">{f.errorMessage}</p>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={readyCount < 1}
          onClick={() => void continueToMapping()}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-40"
        >
          Continue to mapping
          {readyCount > 0 ? ` (${readyCount} ready)` : ""}
        </button>
        {imp.status === "MAPPING" ? (
          <button
            type="button"
            className="text-sm text-muted-foreground hover:underline"
            onClick={() => router.push(`/imports/${imp.id}`)}
          >
            Back to map step
          </button>
        ) : null}
      </div>
    </div>
  );
}