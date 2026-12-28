"use client";

import { useEffect, useState } from "react";

type Row = {
  id: string;
  rowNumber: number;
  sheetName: string;
  normalized: Record<string, unknown>;
  matchProspectId: string | null;
  conflicts: { fuzzyScore?: number; reasons?: unknown[] } | null;
};

export function PossibleDuplicatesPanel({ importId }: { importId: string }) {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    void fetch(
      `/api/imports/${importId}/staging/rows?filter=POSSIBLE_DUPLICATE&page=1&pageSize=50`,
    )
      .then((r) => r.json())
      .then((d) => setRows(d.rows ?? []));
  }, [importId]);

  async function setResolution(rowId: string, action: string) {
    await fetch(`/api/imports/${importId}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rowResolutions: [{ rowId, resolution: { action } }],
      }),
    });
    setRows((prev) => prev.filter((r) => String(r.id) !== rowId));
  }

  if (!rows.length) return null;

  return (
    <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
      <h3 className="mb-2 text-sm font-semibold text-amber-900">
        Possible duplicates ({rows.length})
      </h3>
      <ul className="space-y-3 text-xs">
        {rows.map((r) => (
          <li key={String(r.id)} className="rounded border border-amber-100 bg-white p-2">
            <p className="font-medium">
              Row {r.rowNumber} · {String(r.normalized.firstName ?? "")}{" "}
              {String(r.normalized.lastName ?? "")} → existing prospect
            </p>
            <p className="text-zinc-500">
              Score {r.conflicts?.fuzzyScore ?? "?"} · reasons:{" "}
              {JSON.stringify(r.conflicts?.reasons ?? [])}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded border px-2 py-1"
                onClick={() => void setResolution(String(r.id), "merge")}
              >
                Merge into existing
              </button>
              <button
                type="button"
                className="rounded border px-2 py-1"
                onClick={() => void setResolution(String(r.id), "create")}
              >
                Create as new
              </button>
              <button
                type="button"
                className="rounded border px-2 py-1"
                onClick={() => void setResolution(String(r.id), "skip")}
              >
                Skip row
              </button>
            </div>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="mt-2 text-xs font-medium text-amber-900 underline"
        onClick={() => {
          for (const r of rows) {
            void setResolution(String(r.id), "create");
          }
        }}
      >
        Create all as new
      </button>
    </div>
  );
}