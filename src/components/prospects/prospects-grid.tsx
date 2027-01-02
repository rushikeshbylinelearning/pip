"use client";

import { ProspectDrawer } from "@/components/prospects/prospect-drawer";
import { OrganizationCellEditor } from "@/components/prospects/organization-cell-editor";
import type { OrgEditorResult } from "@/components/prospects/organization-cell-editor";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { saveEmailBulkContext } from "@/lib/email-bulk-context";
import {
  loadGridDensity,
  saveGridDensity,
  useProspectsGridTheme,
  type GridDensity,
} from "@/lib/ag-grid-theme";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ProspectStatus } from "@prisma/client";
import {
  AllCommunityModule,
  ModuleRegistry,
  type CellEditingStoppedEvent,
  type CellValueChangedEvent,
  type ColDef,
  type ColumnState,
  type GridApi,
  type GridReadyEvent,
  type IDatasource,
  type IGetRowsParams,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { Upload, UserPlus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AssignedToCellRenderer,
  EmailCellRenderer,
  EmailStatusCellRenderer,
  LinkedInCellRenderer,
  NameCellRenderer,
  OrganizationCellRenderer,
  RelativeDateCellRenderer,
  StatusCellRenderer,
} from "./grid-cell-renderers";
import { ProspectsBulkBar } from "./prospects-bulk-bar";
import { ProspectsExportDialog } from "./prospects-export-dialog";
import { AddProspectDialog } from "./add-prospect-dialog";
import { ProspectsToolbar } from "./prospects-toolbar";
import { useProspectsSpreadsheet } from "./use-prospects-spreadsheet";
import type { FilterLookups, GridFiltersState, ProspectRow } from "./prospects-types";

export type { FilterLookups, ProspectRow } from "./prospects-types";

ModuleRegistry.registerModules([AllCommunityModule]);

const GRID_STATE_KEY = "pip-prospects-grid-state";
const BLOCK_SIZE = 100;

const PROSPECT_STATUSES: ProspectStatus[] = [
  "NEW",
  "IN_PROGRESS",
  "CONTACTED",
  "REPLIED",
  "NOT_INTERESTED",
  "DO_NOT_CONTACT",
];

async function patchRow(
  id: string,
  version: number,
  changes: Record<string, unknown>,
): Promise<
  | { ok: true; row: ProspectRow }
  | { ok: false; conflict?: ProspectRow }
> {
  const res = await fetch(`/api/prospects/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version, changes }),
  });
  if (res.status === 409) {
    const data = (await res.json()) as { row: ProspectRow | null };
    return { ok: false, conflict: data.row ?? undefined };
  }
  if (!res.ok) return { ok: false };
  const data = (await res.json()) as { row: ProspectRow };
  return { ok: true, row: data.row };
}

function loadColumnState(): ColumnState[] | undefined {
  try {
    const raw = localStorage.getItem(GRID_STATE_KEY);
    if (!raw) return undefined;
    return JSON.parse(raw) as ColumnState[];
  } catch {
    return undefined;
  }
}

function saveColumnState(api: GridApi) {
  try {
    localStorage.setItem(GRID_STATE_KEY, JSON.stringify(api.getColumnState()));
  } catch {
    // ignore
  }
}

function emptyFilters(fixedCampaignId?: string): GridFiltersState {
  return {
    q: "",
    status: "",
    emailStatus: "",
    verificationStale: false,
    assignedToId: "",
    previouslyAssignedToId: "",
    campaignId: fixedCampaignId ?? "",
    importId: "",
    noActivityDays: "",
    organizationId: "",
    organizationName: "",
  };
}

export function ProspectsGrid({
  initialImportId,
  initialProspectId,
  fixedCampaignId,
  currentUserId,
  campaignName,
  campaignActive,
}: {
  initialImportId?: string;
  initialProspectId?: string;
  fixedCampaignId?: string;
  currentUserId?: string;
  campaignName?: string;
  campaignActive?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const gridRef = useRef<AgGridReact<ProspectRow>>(null);
  const [lookups, setLookups] = useState<FilterLookups | null>(null);
  const [filters, setFilters] = useState<GridFiltersState>(() => ({
    ...emptyFilters(fixedCampaignId),
    importId: initialImportId ?? "",
  }));
  const [debouncedQ, setDebouncedQ] = useState("");
  const [density, setDensity] = useState<GridDensity>("default");
  const gridTheme = useProspectsGridTheme(density);
  const openProspectId = searchParams.get("p") ?? initialProspectId ?? null;
  const [selectedCount, setSelectedCount] = useState(0);
  const [filterMatchCount, setFilterMatchCount] = useState<number | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [gridLoading, setGridLoading] = useState(true);
  const [rowCount, setRowCount] = useState<number | null>(null);
  const [bulkScope, setBulkScope] = useState<"selection" | "filter">("selection");
  const [bulkConfirm, setBulkConfirm] = useState<{
    title: string;
    count: number;
    run: () => Promise<void>;
  } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    setDensity(loadGridDensity());
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 300);
    return () => clearTimeout(t);
  }, [filters.q]);

  useEffect(() => {
    void fetch("/api/prospects/lookups")
      .then((r) => r.json())
      .then((data: FilterLookups) => setLookups(data))
      .catch(() => {});
  }, []);

  const hasActiveFilters =
    !!debouncedQ ||
    !!filters.status ||
    !!filters.emailStatus ||
    !!filters.verificationStale ||
    !!filters.assignedToId ||
    !!filters.previouslyAssignedToId ||
    !!filters.campaignId ||
    !!filters.importId ||
    !!filters.noActivityDays ||
    !!filters.organizationId;

  const buildFilterQuery = useCallback(() => {
    const search = new URLSearchParams();
    if (debouncedQ) search.set("q", debouncedQ);
    if (filters.status) search.set("status", filters.status);
    if (filters.emailStatus) search.set("emailStatus", filters.emailStatus);
    if (filters.verificationStale) search.set("verificationStale", "true");
    if (filters.assignedToId) search.set("assignedToId", filters.assignedToId);
    if (filters.previouslyAssignedToId) {
      search.set("previouslyAssignedToId", filters.previouslyAssignedToId);
    }
    if (filters.campaignId) search.set("campaignId", filters.campaignId);
    if (filters.importId) search.set("importId", filters.importId);
    if (filters.organizationId) search.set("organizationId", filters.organizationId);
    if (filters.noActivityDays) {
      search.set("noActivityDays", filters.noActivityDays);
    }
    const api = gridRef.current?.api;
    if (api) {
      search.set("sortModel", JSON.stringify(api.getColumnState().filter((c) => c.sort)));
      search.set("filterModel", JSON.stringify(api.getFilterModel()));
    }
    return search;
  }, [debouncedQ, filters]);

  const buildQueryParams = useCallback(
    (params: IGetRowsParams) => {
      const search = buildFilterQuery();
      search.set("startRow", String(params.startRow));
      search.set("endRow", String(params.endRow));
      search.set("sortModel", JSON.stringify(params.sortModel));
      search.set("filterModel", JSON.stringify(params.filterModel));
      return search.toString();
    },
    [buildFilterQuery],
  );

  const refreshTotalCount = useCallback(() => {
    void fetch(`/api/prospects/count?${buildFilterQuery()}`)
      .then((r) => r.json())
      .then((d: { count: number }) => setTotalCount(d.count))
      .catch(() => {});
  }, [buildFilterQuery]);

  useEffect(() => {
    refreshTotalCount();
  }, [refreshTotalCount]);

  const createDatasource = useCallback((): IDatasource => {
    return {
      getRows: (params: IGetRowsParams) => {
        setGridLoading(true);
        fetch(`/api/prospects?${buildQueryParams(params)}`)
          .then((r) => {
            if (!r.ok) throw new Error("load failed");
            return r.json();
          })
          .then((data: { rows: ProspectRow[]; lastRow: number }) => {
            params.successCallback(data.rows, data.lastRow);
            setRowCount(data.lastRow);
            setGridLoading(false);
          })
          .catch(() => {
            params.failCallback();
            setGridLoading(false);
          });
      },
    };
  }, [buildQueryParams]);

  const refreshDatasource = useCallback(() => {
    const api = gridRef.current?.api;
    if (!api) return;
    api.setGridOption("datasource", createDatasource());
    api.purgeInfiniteCache();
    setBulkScope("selection");
    refreshTotalCount();
  }, [createDatasource, refreshTotalCount]);

  useEffect(() => {
    refreshDatasource();
  }, [refreshDatasource]);

  useEffect(() => {
    if (initialImportId) {
      setFilters((f) => ({ ...f, importId: initialImportId }));
    }
  }, [initialImportId]);

  useEffect(() => {
    if (fixedCampaignId) {
      setFilters((f) => ({ ...f, campaignId: fixedCampaignId }));
    }
  }, [fixedCampaignId]);

  const openProspect = useCallback(
    (id: string) => {
      const next = new URLSearchParams(searchParams.toString());
      next.set("p", id);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  useEffect(() => {
    const activeProspectId = openProspectId;
    if (!activeProspectId) return;
    function onKey(e: KeyboardEvent) {
      const currentId = activeProspectId;
      if (!currentId) return;
      if (e.key !== "j" && e.key !== "k") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }
      const api = gridRef.current?.api;
      if (!api) return;
      const ids: string[] = [];
      api.forEachNode((node) => {
        if (node.data?.id) ids.push(node.data.id);
      });
      const idx = ids.indexOf(currentId);
      if (idx < 0) return;
      const nextIdx = e.key === "j" ? idx + 1 : idx - 1;
      if (nextIdx >= 0 && nextIdx < ids.length) {
        e.preventDefault();
        openProspect(ids[nextIdx]!);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openProspectId, openProspect]);

  function closeProspect() {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("p");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const refreshRow = useCallback(async (id: string) => {
    const res = await fetch(`/api/prospects/${id}`);
    if (!res.ok) return;
    const data = (await res.json()) as { row: ProspectRow };
    const api = gridRef.current?.api;
    const node = api?.getRowNode(id);
    if (node) node.setData(data.row);
  }, []);

  const spreadsheet = useProspectsSpreadsheet({
    patchRow,
    refreshRow,
    onOpenProspect: openProspect,
  });

  const applyPatchResult = useCallback(
    async (
      id: string,
      version: number,
      changes: Record<string, unknown>,
      revert: () => void,
    ) => {
      const result = await patchRow(id, version, changes);
      if (result.ok) {
        gridRef.current?.api?.getRowNode(id)?.setData(result.row);
        return;
      }
      if (result.conflict) {
        toast.conflict();
        gridRef.current?.api?.getRowNode(id)?.setData(result.conflict);
      } else {
        await refreshRow(id);
      }
      revert();
    },
    [refreshRow],
  );

  const buildFilterPayload = useCallback(() => {
    const api = gridRef.current?.api;
    return {
      q: debouncedQ || undefined,
      status: filters.status || undefined,
      emailStatus: filters.emailStatus || undefined,
      verificationStale: filters.verificationStale || undefined,
      assignedToId: filters.assignedToId || undefined,
      previouslyAssignedToId: filters.previouslyAssignedToId || undefined,
      organizationId: filters.organizationId || undefined,
      importId: filters.importId || undefined,
      campaignId: filters.campaignId || fixedCampaignId || undefined,
      noActivityDays: filters.noActivityDays
        ? Number(filters.noActivityDays)
        : undefined,
      sortModel: [] as { colId: string; sort: string }[],
      filterModel: (api?.getFilterModel() ?? {}) as Record<string, unknown>,
    };
  }, [debouncedQ, filters, fixedCampaignId]);

  const onCellValueChanged = useCallback(
    (e: CellValueChangedEvent<ProspectRow>) => {
      if (!e.data || e.oldValue === e.newValue) return;
      const colId = e.column.getColId();
      const field = e.colDef.field;
      if (field === "organizationName") return;
      const changes: Record<string, unknown> = {};
      if (colId === "assignedToId") {
        changes.assignedToId = e.data.assignedToId || null;
      } else if (field) {
        changes[field] = e.newValue;
      } else {
        return;
      }
      const undoField = colId === "assignedToId" ? "assignedToId" : field!;
      void (async () => {
        const result = await patchRow(e.data!.id, e.data!.version, changes);
        if (result.ok) {
          e.node.setData(result.row);
          spreadsheet.pushUndo({
            id: e.data!.id,
            version: e.data!.version,
            field: undoField,
            oldValue: colId === "assignedToId" ? e.data!.assignedToId : e.oldValue,
            newValue: changes[undoField],
          });
          return;
        }
        if (result.conflict) {
          toast.conflict();
          if (result.conflict) e.node.setData(result.conflict);
        } else {
          await refreshRow(e.data!.id);
        }
        if (colId === "assignedToId") {
          e.node.setDataValue("assignedToName", e.oldValue);
        } else if (field) {
          e.node.setDataValue(field, e.oldValue);
        }
      })();
    },
    [refreshRow, spreadsheet],
  );

  const onCellEditingStopped = useCallback(
    (e: CellEditingStoppedEvent<ProspectRow>) => {
      if (!e.data || e.colDef.field !== "organizationName") return;
      const result = e.newValue as OrgEditorResult | string | null;
      if (!result || typeof result === "string") return;
      if (result.kind === "unchanged") return;
      const changes: Record<string, unknown> =
        result.kind === "id"
          ? { organizationId: result.organizationId }
          : { newOrganizationName: result.newOrganizationName };
      void applyPatchResult(e.data.id, e.data.version, changes, () =>
        e.node.setDataValue("organizationName", e.oldValue),
      );
    },
    [applyPatchResult],
  );

  const isAdmin = lookups?.isAdmin ?? false;
  const permissions = lookups?.permissions ?? [];
  const canExport = lookups?.canExport ?? isAdmin;
  const canImport = isAdmin || permissions.includes("imports.create");
  const canCreate = isAdmin || permissions.includes("prospects.create");

  const { contextMenu, setContextMenu } = spreadsheet;
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [contextMenu, setContextMenu]);

  const columnDefs = useMemo<ColDef<ProspectRow>[]>(() => {
    const userIds = (lookups?.users ?? []).map((u) => u.id);
    const userLabel = (id: string) =>
      lookups?.users.find((u) => u.id === id)?.name ?? id;

    return [
      {
        colId: "select",
        headerName: "",
        width: 48,
        maxWidth: 48,
        pinned: "left",
        checkboxSelection: true,
        headerCheckboxSelection: true,
        sortable: false,
        filter: false,
        resizable: false,
      },
      {
        colId: "name",
        headerName: "Name",
        pinned: "left",
        flex: 1.2,
        minWidth: 200,
        sortable: false,
        filter: false,
        cellRenderer: NameCellRenderer,
        valueGetter: (p) =>
          p.data ? `${p.data.firstName} ${p.data.lastName}` : "",
      },
      {
        field: "title",
        headerName: "Title",
        flex: 1.2,
        minWidth: 120,
        editable: true,
      },
      {
        field: "organizationName",
        headerName: "Organization",
        flex: 1.2,
        minWidth: 160,
        editable: true,
        cellEditor: OrganizationCellEditor,
        cellRenderer: OrganizationCellRenderer,
      },
      {
        field: "email",
        headerName: "Email",
        flex: 1.4,
        minWidth: 180,
        editable: false,
        cellRenderer: EmailCellRenderer,
      },
      {
        field: "emailStatus",
        headerName: "Email status",
        width: 140,
        editable: false,
        cellRenderer: EmailStatusCellRenderer,
      },
      {
        field: "status",
        headerName: "Status",
        width: 150,
        editable: true,
        cellEditor: "agSelectCellEditor",
        cellEditorParams: { values: PROSPECT_STATUSES },
        cellRenderer: StatusCellRenderer,
      },
      {
        colId: "assignedToId",
        field: "assignedToName",
        headerName: "Assigned to",
        flex: 1,
        minWidth: 140,
        editable: isAdmin,
        cellEditor: "agSelectCellEditor",
        cellEditorParams: {
          values: ["", ...userIds],
          formatValue: (v: string) => (v ? userLabel(v) : "—"),
        },
        cellRenderer: AssignedToCellRenderer,
        valueSetter: (p) => {
          if (!p.data) return false;
          p.data.assignedToId = p.newValue || null;
          p.data.assignedToName = p.newValue ? userLabel(p.newValue) : null;
          return true;
        },
      },
      {
        field: "linkedinUrl",
        headerName: "LinkedIn",
        width: 72,
        editable: false,
        cellRenderer: LinkedInCellRenderer,
      },
      {
        field: "location",
        headerName: "Location",
        flex: 1,
        minWidth: 100,
        editable: true,
        hide: true,
      },
      { field: "seniority", headerName: "Seniority", hide: true, minWidth: 120 },
      { field: "visitType", headerName: "Visit type", hide: true, minWidth: 120 },
      {
        field: "isAttendee",
        headerName: "Attendee",
        hide: true,
        width: 90,
        valueFormatter: (p) => (p.value == null ? "" : p.value ? "Yes" : "No"),
      },
      {
        field: "isPublisher",
        headerName: "Publisher",
        hide: true,
        width: 90,
        valueFormatter: (p) => (p.value == null ? "" : p.value ? "Yes" : "No"),
      },
      { field: "orgIndustry", headerName: "Industry", hide: true, minWidth: 120 },
      { field: "orgSizeRange", headerName: "Company size", hide: true, minWidth: 110 },
      { field: "orgWebsite", headerName: "Website", hide: true, minWidth: 140 },
      { field: "campaignName", headerName: "Campaign", hide: true, minWidth: 140 },
      { field: "initialChannel", headerName: "Initial channel", hide: true, minWidth: 130 },
      { field: "outreachEmailAccount", headerName: "Email account", hide: true, minWidth: 140 },
      { field: "sourceDate", headerName: "Source date", hide: true, minWidth: 120 },
      { field: "detail1", headerName: "Detail 1", hide: true, minWidth: 120 },
      { field: "detail2", headerName: "Detail 2", hide: true, minWidth: 120 },
      {
        field: "lastActivityAt",
        headerName: "Last activity",
        width: 120,
        editable: false,
        cellRenderer: RelativeDateCellRenderer,
      },
      {
        field: "updatedAt",
        headerName: "Updated",
        width: 120,
        editable: false,
        cellRenderer: RelativeDateCellRenderer,
      },
    ];
  }, [lookups, isAdmin]);

  const defaultColDef = useMemo<ColDef>(
    () => ({
      sortable: true,
      filter: false,
      resizable: true,
      cellClassRules: spreadsheet.cellClassRules,
    }),
    [spreadsheet.cellClassRules],
  );

  const onGridReady = useCallback(
    (event: GridReadyEvent) => {
      const saved = loadColumnState();
      if (saved?.length) {
        event.api.applyColumnState({ state: saved, applyOrder: true });
      }
      event.api.setGridOption("datasource", createDatasource());
    },
    [createDatasource],
  );

  const onSelectionChanged = useCallback(() => {
    const api = gridRef.current?.api;
    if (!api) return;
    setSelectedCount(api.getSelectedRows().length);
  }, []);

  async function loadFilterCount() {
    const res = await fetch(`/api/prospects/count?${buildFilterQuery()}`);
    if (!res.ok) return;
    const data = (await res.json()) as { count: number };
    setFilterMatchCount(data.count);
  }

  async function runBulk(action: string, value?: string) {
    const api = gridRef.current?.api;
    const body: Record<string, unknown> = { action, value };
    if (bulkScope === "filter") {
      body.filter = buildFilterPayload();
    } else {
      body.ids = api?.getSelectedRows().map((r) => r.id) ?? [];
    }
    const res = await fetch("/api/prospects/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(data.error ?? "Bulk action failed");
      return;
    }
    toast.success(`Updated ${data.updated} prospects`);
    api?.deselectAll();
    refreshDatasource();
    setBulkConfirm(null);
    setSelectedCount(0);
    setBulkScope("selection");
  }

  function openExportDialog(scope: "selection" | "filter" = "filter") {
    setExportOpen(true);
    void (scope === "filter" ? loadFilterCount() : undefined);
  }

  function visibleColumnIds(): string[] {
    const api = gridRef.current?.api;
    if (!api) return [];
    return api
      .getAllDisplayedColumns()
      .map((c) => c.getColId())
      .filter((id) => id !== "select");
  }

  function saveBulkContext(mode: "generate" | "verify" | "enrich") {
    if (bulkScope === "filter") {
      saveEmailBulkContext({ filter: buildFilterPayload(), mode });
    } else {
      const ids = gridRef.current?.api?.getSelectedRows().map((r) => r.id) ?? [];
      saveEmailBulkContext({ prospectIds: ids, mode });
    }
    router.push("/email-intelligence?tab=bulk");
  }

  const effectiveBulkCount =
    bulkScope === "filter" ? (filterMatchCount ?? 0) : selectedCount;

  const showBulkBar = selectedCount > 0 || bulkScope === "filter";
  const showEmpty =
    !gridLoading && rowCount === 0 && !hasActiveFilters && isAdmin !== undefined;
  const showNoResults = !gridLoading && rowCount === 0 && hasActiveFilters;

  const headerCount = totalCount != null ? formatNumber(totalCount) : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <PageHeader
        title={campaignName ?? "Prospects"}
        breadcrumbs={
          campaignName
            ? [
                { label: "Campaigns", href: "/campaigns" },
                { label: campaignName },
              ]
            : undefined
        }
        description={
          campaignName && campaignActive === false
            ? "Inactive campaign"
            : headerCount
              ? `${headerCount} matching records`
              : campaignName
                ? "Prospects in this campaign"
                : "Search, filter, and manage your pipeline."
        }
        actions={
          <>
            {canImport ? (
              <Button variant="outline" size="sm" asChild>
                <Link href="/imports/new">
                  <Upload className="size-4" />
                  Import
                </Link>
              </Button>
            ) : null}
            {canExport ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => openExportDialog(selectedCount ? "selection" : "filter")}
              >
                Export
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              onClick={() =>
                canCreate
                  ? setAddOpen(true)
                  : toast.error("You don't have access. Ask your admin.")
              }
            >
              <UserPlus className="size-4" />
              Add prospect
            </Button>
          </>
        }
      />

      <ProspectsToolbar
        filters={filters}
        onFiltersChange={setFilters}
        lookups={lookups}
        currentUserId={currentUserId}
        fixedCampaignId={fixedCampaignId}
        density={density}
        onDensityChange={(d) => {
          setDensity(d);
          saveGridDensity(d);
        }}
      />

      <div className="relative min-h-0 flex-1">
        {showEmpty ? (
          <EmptyState
            icon={Upload}
            title="No prospects yet"
            description="Import a CSV or Excel file to populate your workspace."
            action={
              isAdmin
                ? { label: "Import your first file", href: "/imports/new" }
                : undefined
            }
            className="absolute inset-0 z-10 bg-background/90"
          />
        ) : null}
        {showNoResults ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/80">
            <div className="text-center">
              <p className="text-section-title">No results</p>
              <p className="mt-1 text-table text-muted-foreground">
                Try adjusting your search or filters.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-4"
                onClick={() => setFilters(emptyFilters(fixedCampaignId))}
              >
                Clear filters
              </Button>
            </div>
          </div>
        ) : null}
        <AgGridReact<ProspectRow>
          ref={gridRef}
          theme={gridTheme}
          columnDefs={columnDefs}
          defaultColDef={defaultColDef}
          rowModelType="infinite"
          cacheBlockSize={BLOCK_SIZE}
          maxBlocksInCache={8}
          infiniteInitialRowCount={BLOCK_SIZE}
          rowSelection={{
            mode: "multiRow",
            enableClickSelection: false,
            checkboxes: false,
            headerCheckbox: false,
          }}
          loading={gridLoading}
          singleClickEdit
          stopEditingWhenCellsLoseFocus
          enterNavigatesVertically
          enterNavigatesVerticallyAfterEdit
          undoRedoCellEditing={false}
          suppressClipboardApi
          onCellKeyDown={spreadsheet.onCellKeyDown}
          onGridReady={onGridReady}
          onCellContextMenu={(e) => {
            if (!e.data || !e.event) return;
            e.event.preventDefault();
            spreadsheet.onCellContextMenu(
              e.data,
              (e.event as MouseEvent).clientX,
              (e.event as MouseEvent).clientY,
            );
          }}
          onColumnHeaderContextMenu={(e) => {
            if (!("getColDef" in e.column)) return;
            const field = e.column.getColDef().field;
            if (!field || field === "organizationName" || field === "email") return;
            (e as { event?: MouseEvent }).event?.preventDefault();
            const api = gridRef.current?.api;
            const rows = api?.getSelectedRows() ?? [];
            if (!rows.length) {
              toast.error("Select rows first.");
              return;
            }
            const val = window.prompt(`Set ${field} for ${rows.length} selected row(s)`);
            if (val == null) return;
            const updates = rows.map((r) => ({
              id: r.id,
              version: r.version,
              field,
              value: val,
            }));
            void fetch("/api/prospects/bulk", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "cell_updates", updates }),
            }).then(async (res) => {
              const data = await res.json();
              if (!res.ok) {
                toast.error(data.error ?? "Update failed");
                return;
              }
              toast.success(`Updated ${data.updated} prospects`);
              refreshDatasource();
            });
          }}
          onColumnMoved={(e) => e.api && saveColumnState(e.api)}
          onColumnVisible={(e) => e.api && saveColumnState(e.api)}
          onColumnResized={(e) => e.api && saveColumnState(e.api)}
          onSelectionChanged={onSelectionChanged}
          onCellValueChanged={onCellValueChanged}
          onCellEditingStopped={onCellEditingStopped}
          onRowClicked={(e) => {
            const target = e.event?.target as HTMLElement | undefined;
            const colId = target?.closest("[col-id]")?.getAttribute("col-id") ?? "";
            if (
              colId === "select" ||
              colId === "ag-Grid-SelectionColumn" ||
              target?.closest(
                "button, a, input, .ag-selection-checkbox, .ag-checkbox, .ag-checkbox-input",
              )
            ) {
              return;
            }
            if (e.data) openProspect(e.data.id);
          }}
          getRowId={(p) => p.data.id}
          animateRows={false}
          className="h-full w-full"
        />
      </div>

      {showBulkBar ? (
        <ProspectsBulkBar
          selectedCount={selectedCount}
          effectiveCount={effectiveBulkCount}
          bulkScope={bulkScope}
          isAdmin={isAdmin}
          users={lookups?.users ?? []}
          campaigns={lookups?.campaigns ?? []}
          onClose={() => {
            gridRef.current?.api?.deselectAll();
            setBulkScope("selection");
            setFilterMatchCount(null);
          }}
          onSelectAllFilter={async () => {
            await loadFilterCount();
            setBulkScope("filter");
          }}
          onClearScope={() => {
            setBulkScope("selection");
            setFilterMatchCount(null);
          }}
          onBulk={(action, value, title, count) => {
            setBulkConfirm({
              title,
              count,
              run: () => runBulk(action, value),
            });
          }}
          onFindEmails={() => saveBulkContext("generate")}
          onCheckEmails={() => saveBulkContext("verify")}
          onEnrich={() => saveBulkContext("enrich")}
          onExport={
            canExport
              ? () => openExportDialog(bulkScope === "selection" ? "selection" : "filter")
              : undefined
          }
        />
      ) : null}

      {canExport ? (
        <ProspectsExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          customFields={lookups?.customFields ?? []}
          visibleColumnIds={visibleColumnIds()}
          scope={selectedCount > 0 ? "selection" : "filter"}
          selectionCount={selectedCount}
          filterCount={filterMatchCount ?? totalCount}
          buildFilterPayload={buildFilterPayload}
          selectedIds={gridRef.current?.api?.getSelectedRows().map((r) => r.id) ?? []}
          filterSummary={buildFilterPayload()}
        />
      ) : null}

      {spreadsheet.contextMenu ? (
        <div
          className="fixed z-50 min-w-[180px] rounded-md border border-border bg-popover py-1 text-sm shadow-md"
          style={{
            left: spreadsheet.contextMenu.x,
            top: spreadsheet.contextMenu.y,
          }}
          role="menu"
        >
          {[
            { label: "Open", run: () => openProspect(spreadsheet.contextMenu!.row.id) },
            {
              label: "Copy email",
              run: () =>
                void navigator.clipboard.writeText(spreadsheet.contextMenu!.row.email ?? ""),
              hidden: !spreadsheet.contextMenu.row.email,
            },
            {
              label: "Copy LinkedIn",
              run: () =>
                void navigator.clipboard.writeText(spreadsheet.contextMenu!.row.linkedinUrl ?? ""),
              hidden: !spreadsheet.contextMenu.row.linkedinUrl,
            },
          ]
            .filter((i) => !("hidden" in i) || !i.hidden)
            .map((item) => (
              <button
                key={item.label}
                type="button"
                className="block w-full px-3 py-1.5 text-left hover:bg-muted"
                onClick={() => {
                  item.run();
                  spreadsheet.setContextMenu(null);
                }}
              >
                {item.label}
              </button>
            ))}
        </div>
      ) : null}

      <ConfirmDialog
        open={!!spreadsheet.pastePreview}
        onOpenChange={(open) => !open && spreadsheet.setPastePreview(null)}
        title={spreadsheet.pastePreview?.title ?? "Apply paste?"}
        description="Clipboard values will update matching cells. Invalid values are skipped."
        confirmLabel="Apply"
        onConfirm={async () => {
          if (!spreadsheet.pastePreview) return;
          try {
            await spreadsheet.pastePreview.apply();
            toast.success("Paste applied");
            refreshDatasource();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Paste failed");
          }
          spreadsheet.setPastePreview(null);
        }}
      />

      <ConfirmDialog
        open={!!bulkConfirm}
        onOpenChange={(open) => !open && setBulkConfirm(null)}
        title={bulkConfirm?.title ?? "Confirm"}
        description={
          bulkConfirm
            ? `This affects ${bulkConfirm.count.toLocaleString()} prospect(s).`
            : undefined
        }
        confirmLabel="Continue"
        onConfirm={async () => {
          if (bulkConfirm) await bulkConfirm.run();
        }}
      />

      <AddProspectDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={() => {
          setAddOpen(false);
          refreshDatasource();
        }}
      />

      {openProspectId ? (
        <ProspectDrawer
          prospectId={openProspectId}
          isAdmin={isAdmin}
          onClose={closeProspect}
          onUpdated={(row) => {
            gridRef.current?.api?.getRowNode(row.id)?.setData(row);
          }}
        />
      ) : null}
    </div>
  );
}