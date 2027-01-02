"use client";

import type { ImportStepProps } from "@/components/imports/import-wizard";
import { ImportWizardFooter } from "@/components/imports/import-wizard-footer";
import { formatNumber } from "@/lib/format";

function formatEta(seconds: number | null | undefined): string | null {
  if (seconds == null || seconds <= 0) return null;
  if (seconds < 60) return `${seconds} seconds left`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m} min ${s} sec left` : `${m} min left`;
}

export function ImportRunStep({ imp, onRefresh, onGoToStep }: ImportStepProps) {
  const live = imp.liveProgress;
  const done = live?.saved ?? imp.processedRows;
  const total = live?.total || imp.totalRows;
  const percent =
    total > 0 ? Math.min(100, Math.round((done / total) * 100)) : live?.percent ?? 0;
  const eta = formatEta(live?.etaSeconds);

  async function control(action: "pause" | "resume" | "cancel") {
    await fetch(`/api/imports/${imp.id}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    await onRefresh();
  }

  if (imp.status !== "IMPORTING" && imp.status !== "PAUSED") {
    return (
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Import</h2>
        <p className="text-sm text-muted-foreground">
          The import has not started yet. Go back to Check to start it.
        </p>
        <ImportWizardFooter onBack={() => onGoToStep(2)} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">
          {imp.status === "PAUSED" ? "Import paused" : "Importing"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          You can leave this page. The import will continue.
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span>
            {formatNumber(done)} of {formatNumber(total)} rows done
          </span>
          <span className="font-medium">{percent}%</span>
        </div>
        <div
          className="h-2 overflow-hidden rounded bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label="Import progress"
        >
          <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
        </div>
        <p className="text-sm text-muted-foreground">
          {eta ?? (imp.status === "PAUSED" ? "Paused" : "Estimating time left…")}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {imp.status === "IMPORTING" ? (
          <button
            type="button"
            className="rounded-md border border-border px-3 py-1.5 text-sm"
            onClick={() => void control("pause")}
          >
            Pause
          </button>
        ) : (
          <button
            type="button"
            className="rounded-md border border-border px-3 py-1.5 text-sm"
            onClick={() => void control("resume")}
          >
            Resume
          </button>
        )}
        <button
          type="button"
          className="rounded-md border border-border px-3 py-1.5 text-sm"
          onClick={() => void control("cancel")}
        >
          Cancel
        </button>
      </div>

      <ImportWizardFooter onBack={() => onGoToStep(2)} backDisabled />
    </div>
  );
}
