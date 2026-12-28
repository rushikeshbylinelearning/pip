"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  defaultVisibleColumnIds,
  listExportColumnCatalog,
} from "@/modules/prospects/export-columns";
import { toast } from "@/lib/toast";
import { useMemo, useState } from "react";
import type { ProspectExportFormat } from "@prisma/client";

export type ExportScope = "selection" | "filter" | "view";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customFields: { key: string; label: string }[];
  visibleColumnIds: string[];
  scope: ExportScope;
  selectionCount: number;
  filterCount: number | null;
  buildFilterPayload: () => Record<string, unknown>;
  selectedIds: string[];
  filterSummary: Record<string, unknown>;
};

const COL_MAP: Record<string, string> = {
  name: "firstName",
  organizationName: "organizationName",
};

export function ProspectsExportDialog({
  open,
  onOpenChange,
  customFields,
  visibleColumnIds,
  scope,
  selectionCount,
  filterCount,
  buildFilterPayload,
  selectedIds,
  filterSummary,
}: Props) {
  const catalog = useMemo(
    () => listExportColumnCatalog(customFields),
    [customFields],
  );

  const initialCols = useMemo(() => {
    const fromGrid = visibleColumnIds
      .map((id) => COL_MAP[id] ?? id)
      .filter((id) => catalog.some((c) => c.id === id));
  const base = fromGrid.length ? fromGrid : defaultVisibleColumnIds();
    return new Set(base);
  }, [visibleColumnIds, catalog]);

  const [format, setFormat] = useState<ProspectExportFormat>("XLSX");
  const [exportScope, setExportScope] = useState<ExportScope>(scope);
  const [columnIds, setColumnIds] = useState<Set<string>>(initialCols);
  const [includeAllEmails, setIncludeAllEmails] = useState(false);
  const [includeActivity, setIncludeActivity] = useState(true);
  const [dateFormat, setDateFormat] = useState<"iso" | "excel">("excel");
  const [busy, setBusy] = useState(false);

  function toggleCol(id: string) {
    setColumnIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runExport() {
    if (!columnIds.size) {
      toast.error("Select at least one column.");
      return;
    }
    setBusy(true);
    try {
      const ids =
        exportScope === "selection" && selectedIds.length ? selectedIds : undefined;
      const filter =
        exportScope === "filter" || exportScope === "view"
          ? buildFilterPayload()
          : undefined;

      const res = await fetch("/api/prospects/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format,
          scope: exportScope,
          ids,
          filter,
          columnIds: [...columnIds],
          includeAllEmails,
          includeLastActivitySummary: includeActivity,
          dateFormat,
          filterSummary,
        }),
      });

      if (res.status === 200 && res.headers.get("Content-Disposition")) {
        const blob = await res.blob();
        const disp = res.headers.get("Content-Disposition") ?? "";
        const match = /filename="([^"]+)"/.exec(disp);
        const filename = match?.[1] ?? `prospects.${format === "XLSX" ? "xlsx" : "csv"}`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        toast.success("Export downloaded.");
        onOpenChange(false);
        return;
      }

      const data = (await res.json()) as {
        error?: string;
        mode?: string;
        downloadUrl?: string;
        rowCount?: number;
        backgroundJobId?: string;
      };
      if (!res.ok) {
        toast.error(data.error ?? "Export failed");
        return;
      }
      if (data.mode === "async") {
        toast.success(
          `Exporting ${data.rowCount?.toLocaleString() ?? ""} rows in the background. Check the job indicator when ready.`,
        );
        onOpenChange(false);
      }
    } finally {
      setBusy(false);
    }
  }

  const rowHint =
    exportScope === "selection"
      ? `${selectionCount.toLocaleString()} selected`
      : `${(filterCount ?? 0).toLocaleString()} matching filter`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Export prospects</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div>
            <Label className="text-caption">Format</Label>
            <div className="mt-1 flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={format === "XLSX" ? "default" : "outline"}
                onClick={() => setFormat("XLSX")}
              >
                XLSX
              </Button>
              <Button
                type="button"
                size="sm"
                variant={format === "CSV" ? "default" : "outline"}
                onClick={() => setFormat("CSV")}
              >
                CSV
              </Button>
            </div>
          </div>

          <div>
            <Label className="text-caption">Scope · {rowHint}</Label>
            <select
              className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1.5"
              value={exportScope}
              onChange={(e) => setExportScope(e.target.value as ExportScope)}
            >
              <option value="selection" disabled={!selectionCount}>
                Selected rows
              </option>
              <option value="filter">Current filter</option>
              <option value="view">Current view (filter + column layout)</option>
            </select>
          </div>

          <div className="space-y-2">
            <Label className="text-caption">Columns</Label>
            <div className="max-h-40 overflow-y-auto rounded-md border border-border p-2">
              {catalog.map((col) => (
                <label
                  key={col.id}
                  className="flex cursor-pointer items-center gap-2 py-0.5 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={columnIds.has(col.id)}
                    onChange={() => toggleCol(col.id)}
                  />
                  <span>{col.header}</span>
                  <span className="text-muted-foreground">({col.group})</span>
                </label>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeAllEmails}
              onChange={(e) => setIncludeAllEmails(e.target.checked)}
            />
            Include up to 5 emails per prospect (separate columns)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeActivity}
              onChange={(e) => setIncludeActivity(e.target.checked)}
            />
            Include last activity summary
          </label>
          <div>
            <Label className="text-caption">Date format</Label>
            <select
              className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1.5"
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value as "iso" | "excel")}
            >
              <option value="excel">Excel dates</option>
              <option value="iso">ISO text</option>
            </select>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={busy} onClick={() => void runExport()}>
            {busy ? "Exporting…" : "Export"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}