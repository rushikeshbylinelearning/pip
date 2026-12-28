import {
  uploadFileResumable,
  type UploadProgress,
} from "@/components/imports/chunk-uploader";
import { IMPORT_UPLOAD_FILE_CONCURRENCY } from "@/modules/imports/batch-limits";
import { clientResumeKey } from "@/modules/imports/batch-limits";

export type QueuedUploadStatus =
  | "queued"
  | "uploading"
  | "paused"
  | "scanning"
  | "analyzing"
  | "ready"
  | "failed";

export type QueuedUploadItem = {
  localId: string;
  file: File;
  fileId?: string;
  status: QueuedUploadStatus;
  progress: number;
  speed: string;
  eta: string;
  error?: string;
  paused: boolean;
};

type Listener = (items: QueuedUploadItem[]) => void;

function formatBytes(n: number) {
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export class ImportUploadQueue {
  private items: QueuedUploadItem[] = [];
  private listeners = new Set<Listener>();
  private active = 0;
  private importId: string;
  private pauseFlags = new Map<string, boolean>();

  constructor(importId: string) {
    this.importId = importId;
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.items);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn([...this.items]);
  }

  addFiles(files: File[]) {
    for (const file of files) {
      const localId = `${file.name}-${file.size}-${file.lastModified}`;
      if (this.items.some((i) => i.localId === localId)) continue;
      this.items.push({
        localId,
        file,
        status: "queued",
        progress: 0,
        speed: "—",
        eta: "—",
        paused: false,
      });
    }
    this.emit();
    void this.pump();
  }

  setPaused(localId: string, paused: boolean) {
    const item = this.items.find((i) => i.localId === localId);
    if (!item?.fileId) return;
    this.pauseFlags.set(item.fileId, paused);
    item.paused = paused;
    item.status = paused ? "paused" : item.status === "paused" ? "uploading" : item.status;
    this.emit();
    if (!paused) void this.pump();
  }

  async retry(localId: string) {
    const item = this.items.find((i) => i.localId === localId);
    if (!item) return;
    item.status = "queued";
    item.error = undefined;
    this.emit();
    void this.pump();
  }

  remove(localId: string) {
    this.items = this.items.filter((i) => i.localId !== localId);
    this.emit();
  }

  removeAllFailed() {
    this.items = this.items.filter((i) => i.status !== "failed");
    this.emit();
  }

  mergeServerState(
    serverFiles: Array<{
      id: string;
      originalName: string;
      sizeBytes: string;
      status: string;
      clientResumeKey?: string | null;
      receivedChunks: number[];
      totalChunks: number;
      errorMessage?: string | null;
      sheets?: { length: number }[];
    }>,
  ) {
    const needReselect: string[] = [];
    for (const sf of serverFiles) {
      if (sf.status === "UPLOADING" && sf.receivedChunks.length < sf.totalChunks) {
        const key = sf.clientResumeKey ?? "";
        const matched = this.items.find(
          (i) =>
            clientResumeKey({
              name: i.file.name,
              size: i.file.size,
              lastModified: i.file.lastModified,
            }) === key || (i.file.name === sf.originalName && i.file.size === Number(sf.sizeBytes)),
        );
        if (!matched) needReselect.push(sf.originalName);
      }
    }
    for (const sf of serverFiles) {
      let item = this.items.find((i) => i.fileId === sf.id);
      if (!item) {
        item = this.items.find(
          (i) =>
            i.file.name === sf.originalName &&
            i.file.size === Number(sf.sizeBytes),
        );
        if (item) item.fileId = sf.id;
      }
      if (!item) continue;
      if (sf.status === "ANALYZED") {
        item.status = "ready";
        item.progress = 100;
      } else if (sf.status === "FAILED") {
        item.status = "failed";
        item.error = sf.errorMessage ?? "Failed";
      } else if (sf.status === "ANALYZING" || sf.status === "EXTRACTING") {
        item.status = "analyzing";
        item.progress = 100;
      } else if (sf.status === "SCANNING") {
        item.status = "scanning";
        item.progress = 100;
      } else if (sf.status === "UPLOADING") {
        const pct =
          sf.totalChunks > 0
            ? Math.round((sf.receivedChunks.length / sf.totalChunks) * 100)
            : item.progress;
        item.progress = pct;
        if (!item.paused) item.status = pct >= 100 ? "scanning" : "uploading";
      }
    }
    this.emit();
    return needReselect;
  }

  private async pump() {
    while (this.active < IMPORT_UPLOAD_FILE_CONCURRENCY) {
      const next = this.items.find((i) => i.status === "queued");
      if (!next) break;
      this.active++;
      next.status = "uploading";
      this.emit();
      void this.runOne(next).finally(() => {
        this.active--;
        void this.pump();
      });
    }
  }

  private async runOne(item: QueuedUploadItem) {
    try {
      const reg = await fetch(`/api/imports/${this.importId}/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalName: item.file.name,
          sizeBytes: String(item.file.size),
          lastModifiedMs: String(item.file.lastModified),
          clientResumeKey: clientResumeKey({
            name: item.file.name,
            size: item.file.size,
            lastModified: item.file.lastModified,
          }),
        }),
      });
      if (!reg.ok) {
        const err = await reg.json();
        throw new Error(err.error ?? "Register failed");
      }
      const data = (await reg.json()) as {
        file: { id: string; totalChunks: number };
      };
      item.fileId = data.file.id;
      this.pauseFlags.set(item.fileId, false);

      const statusRes = await fetch(
        `/api/imports/${this.importId}/files/${item.fileId}`,
      );
      const statusJson = (await statusRes.json()) as {
        file: { receivedChunks: number[]; totalChunks: number };
      };

      await uploadFileResumable({
        importId: this.importId,
        file: item.file,
        fileId: item.fileId,
        totalChunks: data.file.totalChunks,
        initialReceived: statusJson.file.receivedChunks ?? [],
        paused: () => this.pauseFlags.get(item.fileId!) === true,
        onProgress: (p: UploadProgress) => {
          item.progress = p.total
            ? Math.round((p.loaded / p.total) * 100)
            : 0;
          item.speed = `${formatBytes(p.speedBps)}/s`;
          item.eta =
            p.etaSec != null ? `${Math.ceil(p.etaSec)}s` : "—";
          this.emit();
        },
      });

      item.status = "scanning";
      item.progress = 100;
      this.emit();
    } catch (error) {
      item.status = "failed";
      item.error = error instanceof Error ? error.message : "Upload failed";
      this.emit();
    }
  }

  getBatchProgress(): { loaded: number; total: number } {
    let total = 0;
    let loaded = 0;
    for (const i of this.items) {
      total += i.file.size;
      loaded += Math.round((i.progress / 100) * i.file.size);
    }
    return { loaded, total };
  }
}