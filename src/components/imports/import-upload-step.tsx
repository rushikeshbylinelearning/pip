"use client";

import { ImportBatchUpload } from "@/components/imports/import-batch-upload";
import type { ImportStepProps } from "@/components/imports/import-wizard";
import { ImportWizardFooter } from "@/components/imports/import-wizard-footer";
import { ImportLiveProgressPanel } from "@/components/imports/import-live-progress";
import { toast } from "@/lib/toast";
import { useState } from "react";

export function ImportUploadStep({
  imp,
  onUpdate,
  onRefresh,
  onGoToStep,
}: ImportStepProps) {
  const [busy, setBusy] = useState(false);
  const readyCount = imp.files.filter(
    (f) => f.status === "ANALYZED" && f.sheets.length > 0,
  ).length;
  const analyzing =
    imp.status === "ANALYZING" ||
    imp.files.some((f) =>
      ["SCANNING", "EXTRACTING", "ANALYZING", "UPLOADING"].includes(f.status),
    );
  const failed = imp.files.filter((f) => f.status === "FAILED");

  async function continueToMatch() {
    if (imp.status === "MAPPING" || imp.status === "REVIEW") {
      onGoToStep(1);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/imports/${imp.id}/continue-mapping`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error ?? "Could not continue");
        return;
      }
      const data = (await res.json()) as { import: ImportStepProps["imp"] };
      if (data.import) onUpdate(data.import);
      await onRefresh();
      onGoToStep(1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Upload your file</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Add a spreadsheet or CSV. We will read the columns for you.
        </p>
      </div>

      {imp.status === "ANALYZING" ? (
        <ImportLiveProgressPanel live={imp.liveProgress} status={imp.status} />
      ) : null}

      <ImportBatchUpload
        imp={imp}
        onUpdate={onUpdate}
        onRefresh={onRefresh}
        allowAddMore
      />

      {failed.length ? (
        <p className="text-sm text-destructive" role="alert">
          {failed.length === 1
            ? `${failed[0]!.originalName} could not be read. Remove it or try another file.`
            : `${failed.length} files could not be read. Remove them or try again.`}
        </p>
      ) : null}

      {!imp.files.length ? (
        <p className="text-sm text-muted-foreground">
          No file yet. Drop a file above or browse to choose one.
        </p>
      ) : null}

      <ImportWizardFooter
        primaryLabel="Continue"
        onPrimary={() => void continueToMatch()}
        primaryDisabled={readyCount < 1 || analyzing}
        primaryBusy={busy}
        hint={
          analyzing && readyCount < 1
            ? "Reading your file…"
            : readyCount < 1
              ? "Choose a file to continue."
              : null
        }
      />
    </div>
  );
}
