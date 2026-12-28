"use client";

import { ProgressPanel } from "@/components/progress-panel";
import type { ImportLiveProgress } from "@/modules/imports/live-progress";
import { formatNumber } from "@/lib/format";

function formatEta(seconds: number | null): string | null {
  if (seconds == null || seconds <= 0) return null;
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}

export function ImportLiveProgressPanel({
  live,
  status,
}: {
  live: ImportLiveProgress | null | undefined;
  status: string;
}) {
  if (!live) {
    return (
      <p className="text-table text-muted-foreground">Loading progress…</p>
    );
  }

  const eta = formatEta(live.etaSeconds);

  return (
    <div className="space-y-3">
      <ProgressPanel
        label={live.headline}
        processed={live.total > 0 ? live.saved : undefined}
        total={live.total > 0 ? live.total : undefined}
        percent={live.percent}
        rowsPerSec={live.rowsPerSecond}
        eta={eta ? `~${eta}` : null}
        status={status === "PAUSED" ? "paused" : "running"}
      />
      <dl className="grid gap-2 rounded-lg border border-border bg-muted/30 p-3 text-table sm:grid-cols-2">
        <div>
          <dt className="text-caption text-muted-foreground">Completed</dt>
          <dd className="font-tabular font-semibold">{formatNumber(live.saved)}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">Remaining</dt>
          <dd className="font-tabular font-semibold">{formatNumber(live.remaining)}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">Total in this step</dt>
          <dd className="font-tabular font-semibold">{formatNumber(live.total)}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">Progress</dt>
          <dd className="font-tabular font-semibold">{live.percent}%</dd>
        </div>
        {live.chunksTotal != null && live.chunksTotal > 0 ? (
          <>
            <div>
              <dt className="text-caption text-muted-foreground">Chunks uploaded</dt>
              <dd className="font-tabular font-semibold">
                {formatNumber(live.chunksReceived ?? 0)} / {formatNumber(live.chunksTotal)}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted-foreground">File data</dt>
              <dd className="font-tabular text-caption">
                {live.bytesLoaded != null && live.bytesTotal
                  ? `${formatBytes(live.bytesLoaded)} / ${formatBytes(live.bytesTotal)}`
                  : "—"}
              </dd>
            </div>
          </>
        ) : null}
      </dl>
      {live.detail ? (
        <p className="text-caption text-muted-foreground">{live.detail}</p>
      ) : null}
    </div>
  );
}

function formatBytes(n: number): string {
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}