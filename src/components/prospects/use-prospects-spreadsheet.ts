"use client";

import type {
  CellEditingStartedEvent,
  CellKeyDownEvent,
  GridApi,
  IRowNode,
} from "ag-grid-community";
import { useCallback, useRef, useState } from "react";
import type { ProspectRow } from "./prospects-types";

type UndoEntry = {
  id: string;
  version: number;
  field: string;
  oldValue: unknown;
  newValue: unknown;
};

export type CellSaveState = "pending" | "error";

type PastePreview = {
  title: string;
  updates: { id: string; version: number; field: string; value: unknown }[];
  apply: () => Promise<void>;
};

const EDITABLE_FIELDS = new Set([
  "title",
  "status",
  "firstName",
  "lastName",
  "location",
  "notes",
  "seniority",
]);

function fieldForCol(colId: string, field?: string): string {
  if (colId === "assignedToId") return "assignedToId";
  return field ?? colId;
}

export function useProspectsSpreadsheet({
  patchRow,
  refreshRow,
  onOpenProspect,
}: {
  patchRow: (
    id: string,
    version: number,
    changes: Record<string, unknown>,
  ) => Promise<
    | { ok: true; row: ProspectRow }
    | { ok: false; conflict?: ProspectRow }
  >;
  refreshRow: (id: string) => Promise<void>;
  onOpenProspect: (id: string) => void;
}) {
  const undoStack = useRef<UndoEntry[]>([]);
  const redoStack = useRef<UndoEntry[]>([]);
  const [cellStates, setCellStates] = useState<Record<string, CellSaveState>>({});
  const [pastePreview, setPastePreview] = useState<PastePreview | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    row: ProspectRow;
  } | null>(null);

  const cellKey = (id: string, field: string) => `${id}:${field}`;

  const pushUndo = useCallback((entry: UndoEntry) => {
    undoStack.current = [...undoStack.current, entry].slice(-20);
    redoStack.current = [];
  }, []);

  const applyPatchWithUndo = useCallback(
    async (
      id: string,
      version: number,
      field: string,
      oldValue: unknown,
      newValue: unknown,
      api: GridApi<ProspectRow> | undefined,
    ) => {
      const key = cellKey(id, field);
      setCellStates((s) => ({ ...s, [key]: "pending" }));
      const result = await patchRow(id, version, { [field]: newValue });
      if (result.ok) {
        api?.getRowNode(id)?.setData(result.row);
        pushUndo({ id, version, field, oldValue, newValue });
        setCellStates((s) => {
          const next = { ...s };
          delete next[key];
          return next;
        });
      } else {
        setCellStates((s) => ({ ...s, [key]: "error" }));
        if (result.conflict) {
          api?.getRowNode(id)?.setData(result.conflict);
        } else {
          await refreshRow(id);
        }
      }
    },
    [patchRow, pushUndo, refreshRow],
  );

  const undo = useCallback(async (api: GridApi<ProspectRow> | undefined) => {
    const entry = undoStack.current.pop();
    if (!entry) return;
    const node = api?.getRowNode(entry.id);
    const row = node?.data;
    if (!row) return;
    redoStack.current.push(entry);
    await applyPatchWithUndo(
      entry.id,
      row.version,
      entry.field,
      entry.newValue,
      entry.oldValue,
      api,
    );
  }, [applyPatchWithUndo]);

  const redo = useCallback(async (api: GridApi<ProspectRow> | undefined) => {
    const entry = redoStack.current.pop();
    if (!entry) return;
    const node = api?.getRowNode(entry.id);
    const row = node?.data;
    if (!row) return;
    undoStack.current.push(entry);
    await applyPatchWithUndo(
      entry.id,
      row.version,
      entry.field,
      entry.oldValue,
      entry.newValue,
      api,
    );
  }, [applyPatchWithUndo]);

  const copySelection = useCallback(
    async (api: GridApi<ProspectRow>, focusedCell?: { field: string }) => {
      const selected = api.getSelectedRows();
      if (selected.length > 1) {
        const cols = api
          .getAllDisplayedColumns()
          .filter((c) => c.getColId() !== "select");
        const lines = selected.map((row) =>
          cols
            .map((c) => {
              const field = c.getColDef().field;
              if (field && field in row) {
                return String((row as Record<string, unknown>)[field] ?? "");
              }
              if (c.getColId() === "name") {
                return `${row.firstName} ${row.lastName}`;
              }
              return "";
            })
            .join("\t"),
        );
        await navigator.clipboard.writeText(lines.join("\n"));
        return;
      }
      if (focusedCell) {
        const node = api.getFocusedCell();
        if (!node) return;
        const rowNode = api.getDisplayedRowAtIndex(node.rowIndex);
        const row = rowNode?.data;
        if (!row) return;
        const val = (row as Record<string, unknown>)[focusedCell.field];
        await navigator.clipboard.writeText(String(val ?? ""));
      }
    },
    [],
  );

  const buildPastePreview = useCallback(
    async (
      api: GridApi<ProspectRow>,
      text: string,
      startRowIndex: number,
      startColId: string,
      startField: string,
    ) => {
      if (!EDITABLE_FIELDS.has(startField)) return;
      const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
      const matrix = lines.map((l) => l.split("\t"));
      const updates: PastePreview["updates"] = [];
      const cols = api.getAllDisplayedColumns().filter((c) => c.getColId() !== "select");
      const startColIndex = cols.findIndex((c) => c.getColId() === startColId);

      for (let r = 0; r < matrix.length; r++) {
        const rowNode = api.getDisplayedRowAtIndex(startRowIndex + r);
        const row = rowNode?.data;
        if (!row) break;
        const line = matrix[r]!;
        for (let c = 0; c < line.length; c++) {
          const col = cols[startColIndex + c];
          if (!col) continue;
          const field = fieldForCol(col.getColId(), col.getColDef().field ?? undefined);
          if (!EDITABLE_FIELDS.has(field)) continue;
          updates.push({
            id: row.id,
            version: row.version,
            field,
            value: line[c],
          });
        }
      }
      if (!updates.length) return;

      const fieldLabel = updates[0]!.field;
      setPastePreview({
        title: `Update ${fieldLabel} on ${updates.length} prospect(s)?`,
        updates,
        apply: async () => {
          const res = await fetch("/api/prospects/bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cell_updates", updates }),
          });
          const data = (await res.json()) as {
            updated?: number;
            skipped?: { reason: string }[];
            error?: string;
          };
          if (!res.ok) {
            throw new Error(data.error ?? "Paste failed");
          }
          if (data.skipped?.length) {
            const msg = data.skipped
              .slice(0, 3)
              .map((s) => s.reason)
              .join("; ");
            throw new Error(`Some cells skipped: ${msg}`);
          }
          api.refreshInfiniteCache();
        },
      });
    },
    [],
  );

  const onCellKeyDown = useCallback(
    (e: CellKeyDownEvent<ProspectRow>) => {
      const ev = e.event as KeyboardEvent | undefined;
      if (!ev || !e.api) return;
      const api = e.api;

      if (ev.key === " " && !ev.target) {
        const node = e.node as IRowNode<ProspectRow>;
        node.setSelected(!node.isSelected());
        ev.preventDefault();
        return;
      }

      if (ev.ctrlKey || ev.metaKey) {
        if (ev.key === "c" || ev.key === "C") {
          const field = e.column.getColDef().field;
          void copySelection(api, field ? { field } : undefined);
          ev.preventDefault();
        }
        if (ev.key === "v" || ev.key === "V") {
          const focused = api.getFocusedCell();
          if (!focused) return;
          const col = api.getColumn(focused.column.getColId());
          const field = fieldForCol(
            col?.getColId() ?? "",
            col?.getColDef().field ?? undefined,
          );
          void navigator.clipboard.readText().then((text) =>
            buildPastePreview(api, text, focused.rowIndex, col?.getColId() ?? "", field),
          );
          ev.preventDefault();
        }
        if (ev.key === "z" && !ev.shiftKey) {
          void undo(api);
          ev.preventDefault();
        }
        if ((ev.key === "z" && ev.shiftKey) || ev.key === "y") {
          void redo(api);
          ev.preventDefault();
        }
      }
    },
    [buildPastePreview, copySelection, redo, undo],
  );

  const cellClassRules = useMemoizedCellClassRules(cellStates);

  return {
    onCellKeyDown,
    cellClassRules,
    pastePreview,
    setPastePreview,
    contextMenu,
    setContextMenu,
    onCellContextMenu: (row: ProspectRow, x: number, y: number) =>
      setContextMenu({ row, x, y }),
    pushUndo,
    cellStates,
    setCellStates,
    retryCell: async (
      id: string,
      version: number,
      field: string,
      value: unknown,
      api: GridApi<ProspectRow> | undefined,
    ) => {
      await applyPatchWithUndo(id, version, field, null, value, api);
    },
    onOpenProspect,
  };
}

function useMemoizedCellClassRules(cellStates: Record<string, CellSaveState>) {
  return {
    "pip-cell-pending": (p: { data?: ProspectRow; colDef: { field?: string } }) => {
      if (!p.data?.id || !p.colDef.field) return false;
      return cellStates[`${p.data.id}:${p.colDef.field}`] === "pending";
    },
    "pip-cell-error": (p: { data?: ProspectRow; colDef: { field?: string } }) => {
      if (!p.data?.id || !p.colDef.field) return false;
      return cellStates[`${p.data.id}:${p.colDef.field}`] === "error";
    },
  };
}