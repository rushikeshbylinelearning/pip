"use client";

import type { ImportStepProps } from "@/components/imports/import-wizard";
import type { ImportDto } from "@/components/imports/import-dto";
import { ImportLiveProgressPanel } from "@/components/imports/import-live-progress";
import { ImportWizardFooter } from "@/components/imports/import-wizard-footer";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useState } from "react";

type StagingSummary = {
  new: number;
  merge: number;
  conflicts: number;
  duplicatesInFile: number;
  possibleDuplicates?: number;
  skipped: number;
  warnings: number;
  total: number;
};

type StagingRow = {
  id: string;
  fileName: string;
  sheetName: string;
  rowNumber: number;
  normalized: Record<string, unknown>;
  errors: unknown;
  conflicts: Array<{ field: string; existing: string; incoming: string }> | null;
  resolution: Record<string, string> | null;
};

const FIELD_LABELS: Record<string, string> = {
  firstName: "First name",
  lastName: "Last name",
  title: "Title",
  organization: "Company",
  email: "Email",
  linkedinUrl: "LinkedIn",
  location: "Location",
  city: "City",
  address: "Address",
  country: "Country",
  notes: "Notes",
  schoolName: "School",
};

export function ImportCheckStep({
  imp,
  onUpdate,
  onRefresh,
  onGoToStep,
}: ImportStepProps) {
  const validating = imp.status === "VALIDATING";
  const isOrg = (imp.type ?? "PROSPECTS") === "ORGANIZATIONS";
  const [summary, setSummary] = useState<StagingSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [rows, setRows] = useState<StagingRow[]>([]);
  const [busy, setBusy] = useState(false);

  const loadSummary = useCallback(async () => {
    const res = await fetch(`/api/imports/${imp.id}/staging/summary`);
    if (!res.ok) {
      setLoadError("Could not load the check results.");
      return;
    }
    const data = (await res.json()) as { summary: StagingSummary };
    setSummary(data.summary);
    setLoadError(null);
  }, [imp.id]);

  useEffect(() => {
    if (imp.status === "REVIEW") void loadSummary();
  }, [imp.status, loadSummary]);

  useEffect(() => {
    if (!review) return;
    const filter =
      review === "conflicts"
        ? "CONFLICT"
        : review === "duplicates"
          ? "POSSIBLE_DUPLICATE"
          : review === "skipped"
            ? "SKIPPED"
            : "WARNING";
    void fetch(`/api/imports/${imp.id}/staging/rows?filter=${filter}&page=1`)
      .then((r) => r.json())
      .then((d: { rows: StagingRow[] }) => setRows(d.rows ?? []))
      .catch(() => setRows([]));
  }, [imp.id, review]);

  async function resolveConflict(
    rowId: string,
    field: string,
    choice: "existing" | "incoming",
  ) {
    await fetch(`/api/imports/${imp.id}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rowResolution: { rowId, field, choice } }),
    });
    setRows((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? { ...row, resolution: { ...(row.resolution ?? {}), [field]: choice } }
          : row,
      ),
    );
  }

  async function applyToAll(field: string, choice: "existing" | "incoming") {
    await fetch(`/api/imports/${imp.id}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bulkResolution: { field, choice } }),
    });
    setRows((prev) =>
      prev.map((row) => ({
        ...row,
        resolution: { ...(row.resolution ?? {}), [field]: choice },
      })),
    );
  }

  async function startImport() {
    setBusy(true);
    try {
      const res = await fetch(`/api/imports/${imp.id}/commit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { import: ImportDto };
      if (data.import) onUpdate(data.import);
      await onRefresh();
      onGoToStep(3);
    } finally {
      setBusy(false);
    }
  }

  if (validating) {
    return (
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Checking your file</h2>
        <p className="text-sm text-muted-foreground">
          We are comparing these rows with prospects already in the workspace.
        </p>
        <ImportLiveProgressPanel live={imp.liveProgress} status={imp.status} />
        <ImportWizardFooter onBack={() => onGoToStep(1)} />
      </div>
    );
  }

  if (imp.status !== "REVIEW") {
    return (
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Check</h2>
        <p className="text-sm text-muted-foreground">
          Finish matching columns first, then we can check the rows.
        </p>
        <ImportWizardFooter onBack={() => onGoToStep(1)} />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Check</h2>
        <p className="text-sm text-destructive">{loadError}</p>
        <ImportWizardFooter
          onBack={() => onGoToStep(1)}
          primaryLabel="Try again"
          onPrimary={() => void loadSummary()}
        />
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Check</h2>
        <p className="text-sm text-muted-foreground">Loading check results…</p>
        <ImportWizardFooter onBack={() => onGoToStep(1)} />
      </div>
    );
  }

  const newCount = summary.new;
  const updateCount = summary.merge + summary.conflicts;
  const importCount = summary.total || newCount + updateCount;
  const noun = isOrg ? "organizations" : "prospects";
  const groups = [
    {
      key: "conflicts",
      count: summary.conflicts,
      title: "Conflicts",
      text: "Some details are different from what we already have. We will keep the current values unless you change them.",
    },
    {
      key: "duplicates",
      count: summary.possibleDuplicates ?? imp.possibleDuplicateCount ?? 0,
      title: "Possible duplicates",
      text: "These rows look similar to people already in the workspace. Review them before importing.",
    },
    {
      key: "skipped",
      count: summary.skipped,
      title: "Skipped rows",
      text: "These rows will not be imported, usually because a name or email is missing.",
    },
    {
      key: "warnings",
      count: summary.warnings,
      title: "Warnings",
      text: "These rows can still be imported, but something looks unusual.",
    },
  ].filter((g) => g.count > 0);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Check</h2>
        <p className="mt-2 text-sm">
          {newCount.toLocaleString()} new {noun} will be added and{" "}
          {updateCount.toLocaleString()} existing ones updated.
        </p>
      </div>

      {groups.length ? (
        <ul className="space-y-2">
          {groups.map((group) => (
            <li
              key={group.key}
              className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border p-3"
            >
              <div>
                <p className="text-sm font-medium">
                  {group.title} · {group.count.toLocaleString()}
                </p>
                <p className="text-sm text-muted-foreground">{group.text}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReview(group.key)}
              >
                Review
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          No conflicts, duplicates, skipped rows, or warnings.
        </p>
      )}

      {review ? (
        <div className="space-y-3 rounded-md border border-border p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Review</p>
            <button
              type="button"
              className="text-sm text-primary underline"
              onClick={() => setReview(null)}
            >
              Close
            </button>
          </div>
          {!rows.length ? (
            <p className="text-sm text-muted-foreground">No rows in this group.</p>
          ) : review === "conflicts" ? (
            rows.map((row) => (
              <div key={row.id} className="space-y-2 rounded-md border border-border p-3">
                <p className="text-sm font-medium">
                  Row {row.rowNumber}
                  {row.normalized.fullName
                    ? ` · ${String(row.normalized.fullName)}`
                    : ""}
                </p>
                {(row.conflicts ?? []).map((conflict) => {
                  const choice = row.resolution?.[conflict.field] ?? "existing";
                  return (
                    <div key={conflict.field} className="space-y-2 text-sm">
                      <p className="font-medium">
                        {FIELD_LABELS[conflict.field] ?? conflict.field}
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          className={`rounded-md border p-2 text-left ${
                            choice === "existing"
                              ? "border-primary bg-primary/5"
                              : "border-border"
                          }`}
                          onClick={() =>
                            void resolveConflict(row.id, conflict.field, "existing")
                          }
                        >
                          <span className="block text-xs text-muted-foreground">
                            Current
                          </span>
                          {conflict.existing}
                        </button>
                        <button
                          type="button"
                          className={`rounded-md border p-2 text-left ${
                            choice === "incoming"
                              ? "border-primary bg-primary/5"
                              : "border-border"
                          }`}
                          onClick={() =>
                            void resolveConflict(row.id, conflict.field, "incoming")
                          }
                        >
                          <span className="block text-xs text-muted-foreground">
                            From your file
                          </span>
                          {conflict.incoming}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="text-xs text-primary underline"
                        onClick={() => void applyToAll(conflict.field, choice as "existing" | "incoming")}
                      >
                        Apply to all
                      </button>
                    </div>
                  );
                })}
              </div>
            ))
          ) : (
            <ul className="space-y-2 text-sm">
              {rows.map((row) => (
                <li key={row.id} className="rounded-md border border-border p-2">
                  Row {row.rowNumber}
                  {row.normalized.fullName
                    ? ` · ${String(row.normalized.fullName)}`
                    : ""}
                  {row.normalized.email ? ` · ${String(row.normalized.email)}` : ""}
                  {row.errors ? (
                    <span className="block text-muted-foreground">
                      {plainError(row.errors)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <ImportWizardFooter
        onBack={() => onGoToStep(1)}
        primaryLabel={`Import ${importCount.toLocaleString()} rows`}
        onPrimary={() => void startImport()}
        primaryBusy={busy}
        primaryDisabled={importCount <= 0}
      />
    </div>
  );
}

function plainError(errors: unknown) {
  if (typeof errors === "string") return errors;
  if (Array.isArray(errors)) return errors.map(String).join(" ");
  if (errors && typeof errors === "object") {
    return Object.values(errors as Record<string, unknown>)
      .map(String)
      .join(" ");
  }
  return "This row needs a look.";
}
