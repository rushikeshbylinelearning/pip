"use client";

import { ImportLiveProgressPanel } from "@/components/imports/import-live-progress";
import { PossibleDuplicatesPanel } from "@/components/imports/possible-duplicates-panel";
import type { ImportLiveProgress } from "@/modules/imports/live-progress";
import { toast } from "@/lib/toast";

import { ImportBatchUpload } from "@/components/imports/import-batch-upload";
import { buildMappingOptionGroups } from "@/components/imports/import-map-options";
import {
  HEADER_ALIAS_MAP,
  MAPPING_CUSTOM_PREFIX,
  MAPPING_EXTRA,
  MAPPING_IGNORE,
  normalizeHeaderLabel,
  type MappingChoice,
  type MappingOptions,
  validateSheetMapping,
} from "@/modules/prospects/import";
import { validateOrgSheetMapping } from "@/modules/imports/org-import/mapping";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

export type ImportDto = {
  id: string;
  name: string;
  type?: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES";
  status: string;
  totalRows: number;
  processedRows: number;
  progressPercent: number;
  newCount?: number;
  mergeCount?: number;
  conflictCount?: number;
  duplicateInFileCount?: number;
  possibleDuplicateCount?: number;
  skippedCount?: number;
  errorCount?: number;
  currentStage?: string | null;
  completedAt?: string | null;
  errorMessage?: string | null;
  liveProgress?: ImportLiveProgress | null;
  files: Array<{
    id: string;
    originalName: string;
    sizeBytes: string;
    totalChunks: number;
    receivedChunks: number[];
    status: string;
    errorMessage?: string | null;
    clientResumeKey?: string | null;
    sheets: Array<{
      id: string;
      sheetName: string;
      headers: string[];
      rowCount: number;
      sampleRows: string[][];
      mapping: Record<string, MappingChoice> | null;
      mappingOptions?: MappingOptions | null;
      included: boolean;
    }>;
  }>;
};

const STEPS = ["Upload", "Map", "Review", "Import", "Report"] as const;

function stepIndex(status: string): number {
  switch (status) {
    case "UPLOADING":
    case "ANALYZING":
      return 0;
    case "MAPPING":
      return 1;
    case "VALIDATING":
    case "REVIEW":
      return 2;
    case "IMPORTING":
    case "PAUSED":
      return 3;
  case "COMPLETED":
    case "FAILED":
    case "CANCELLED":
    case "ROLLED_BACK":
      return 4;
    default:
      return 0;
  }
}

export function ImportWizard({ initial }: { initial: ImportDto }) {
  const [imp, setImp] = useState(initial);
  const activeStep = stepIndex(imp.status);

  const pollActive =
    imp.status === "ANALYZING" ||
    imp.status === "VALIDATING" ||
    imp.status === "IMPORTING" ||
    imp.status === "PAUSED" ||
    imp.status === "UPLOADING" ||
    imp.status === "MAPPING";

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/imports/${imp.id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { import: ImportDto };
    setImp(data.import);
  }, [imp.id]);

  useEffect(() => {
    if (!pollActive) return;
    void refresh();
    const ms =
      imp.status === "IMPORTING" ||
      imp.status === "PAUSED" ||
      imp.status === "UPLOADING"
        ? 1000
        : 2000;
    const id = setInterval(refresh, ms);
    return () => clearInterval(id);
  }, [pollActive, refresh, imp.status]);

  return (
    <div className="space-y-6">
      <MotionStepper active={activeStep} />
      <div className="rounded-lg border border-border bg-card p-6">
        {activeStep === 0 && (
          <UploadStep imp={imp} onUpdate={setImp} onRefresh={refresh} />
        )}
        {activeStep === 1 && (
          <MapStep imp={imp} onUpdate={setImp} onRefresh={refresh} />
        )}
        {activeStep === 2 && (
          <ReviewStep imp={imp} onRefresh={refresh} onUpdate={setImp} />
        )}
        {activeStep === 3 && (
          <ImportStep imp={imp} onRefresh={refresh} onUpdate={setImp} />
        )}
        {activeStep >= 4 && (
          <ReportStep imp={imp} onRefresh={refresh} onUpdate={setImp} />
        )}
      </div>
      <p className="text-xs text-zinc-500">
        Alias map keys: {Object.keys(HEADER_ALIAS_MAP).length} normalized headers
        (see{" "}
        <code className="rounded bg-zinc-100 px-1">src/modules/prospects/import.ts</code>
        ).
      </p>
      <Link href="/imports" className="text-sm text-zinc-600 hover:underline">
        ← All imports
      </Link>
    </div>
  );
}

function MotionStepper({ active }: { active: number }) {
  return (
    <ol className="flex items-center gap-0 text-caption font-medium">
      {STEPS.map((label, idx) => {
        const done = idx < active;
        const current = idx === active;
        return (
          <li key={label} className="flex flex-1 items-center">
            <WizardStepNode
              done={done}
              current={current}
              index={idx + 1}
              label={label}
            />
            {idx < STEPS.length - 1 ? (
              <span
                className={`mx-2 h-px flex-1 ${done ? "bg-primary" : "bg-border"}`}
                aria-hidden
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function WizardStepNode({
  done,
  current,
  index,
  label,
}: {
  done: boolean;
  current: boolean;
  index: number;
  label: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <span
        className={`flex size-8 items-center justify-center rounded-full border-2 text-xs font-semibold ${
          done
            ? "border-primary bg-primary text-primary-foreground"
            : current
              ? "border-primary bg-primary/10 text-primary"
              : "border-border bg-background text-muted-foreground"
        }`}
      >
        {done ? "✓" : index}
      </span>
      <span className={current ? "text-foreground" : "text-muted-foreground"}>{label}</span>
    </div>
  );
}

function UploadStep({
  imp,
  onUpdate,
  onRefresh,
}: {
  imp: ImportDto;
  onUpdate: (v: ImportDto) => void;
  onRefresh: () => Promise<void>;
}) {
  if (imp.status === "ANALYZING") {
    return <MotionAnalyzing imp={imp} />;
  }
  return (
    <ImportBatchUpload
      imp={imp}
      onUpdate={onUpdate}
      onRefresh={onRefresh}
      allowAddMore
    />
  );
}

function MotionAnalyzing({ imp }: { imp: ImportDto }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Scanning files…</p>
      <ImportLiveProgressPanel live={imp.liveProgress} status={imp.status} />
    </div>
  );
}

function MapStep({
  imp,
  onUpdate,
  onRefresh,
}: {
  imp: ImportDto;
  onUpdate: (v: ImportDto) => void;
  onRefresh: () => Promise<void>;
}) {
  const sheets = imp.files.flatMap((f) =>
    f.sheets.map((s) => ({ ...s, fileName: f.originalName })),
  );

  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("GESS import");
  const [customFields, setCustomFields] = useState<{ key: string; label: string }[]>(
    [],
  );
  const [createFieldOpen, setCreateFieldOpen] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldType, setNewFieldType] = useState<
    "TEXT" | "NUMBER" | "BOOLEAN" | "DATE" | "URL"
  >("TEXT");
  const [pendingHeader, setPendingHeader] = useState<{
    sheetId: string;
    header: string;
    mapping: Record<string, MappingChoice>;
  } | null>(null);

  const importType = imp.type ?? "PROSPECTS";
  const optionGroups = useMemo(
    () => buildMappingOptionGroups(customFields, importType),
    [customFields, importType],
  );

  useEffect(() => {
    void fetch("/api/custom-fields")
      .then((r) => r.json())
      .then((d: { fields: { key: string; label: string }[] }) =>
        setCustomFields(d.fields ?? []),
      )
      .catch(() => {});
  }, []);

  async function patchSheet(
    sheetId: string,
    data: {
      mapping?: Record<string, string>;
      mappingOptions?: MappingOptions;
      included?: boolean;
    },
  ) {
    await fetch(`/api/imports/${imp.id}/sheets/${sheetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    await onRefresh();
  }

  async function createCustomField() {
    const res = await fetch("/api/custom-fields", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: newFieldLabel, type: newFieldType }),
    });
    if (!res.ok) {
      toast.error("Could not create custom field");
      return;
    }
    const data = (await res.json()) as { field: { key: string; label: string } };
    setCustomFields((prev) => [...prev, data.field]);
    if (pendingHeader) {
      await patchSheet(pendingHeader.sheetId, {
        mapping: {
          ...pendingHeader.mapping,
          [pendingHeader.header]: `${MAPPING_CUSTOM_PREFIX}${data.field.key}`,
        },
      });
    }
    setCreateFieldOpen(false);
    setNewFieldLabel("");
    setPendingHeader(null);
    toast.success("Custom field created");
  }

  async function copyMapping(sourceSheetId: string) {
    await fetch(`/api/imports/${imp.id}/sheets/${sourceSheetId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    await onRefresh();
  }

  async function continueToReview() {
    setValidationError(null);
    for (const sheet of sheets) {
      if (!sheet.included) continue;
      const result =
        importType === "ORGANIZATIONS"
          ? validateOrgSheetMapping(sheet.mapping ?? {})
          : validateSheetMapping(sheet.mapping ?? {});
      if (!result.ok) {
        setValidationError(`Sheet "${sheet.sheetName}": ${result.message}`);
        return;
      }
    }

    const res = await fetch(`/api/imports/${imp.id}/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        saveTemplate,
        templateName: saveTemplate ? templateName : undefined,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      setValidationError(err.error ?? "Validation failed");
      return;
    }
    await onRefresh();
  }

  const [groups, setGroups] = useState<
    Array<{
      id: string;
      sheetCount: number;
      fileCount: number;
      rowCount: number;
      allMapped: boolean;
    }>
  >([]);

  useEffect(() => {
    void fetch(`/api/imports/${imp.id}/mapping-groups`)
      .then((r) => r.json())
      .then((d: { groups: typeof groups }) => setGroups(d.groups ?? []))
      .catch(() => {});
  }, [imp.id, imp.files]);

  const includedSheets = sheets.filter((s) => s.included);
  const totalRows = includedSheets.reduce((n, s) => n + s.rowCount, 0);
  const groupsNeedingMapping = groups.filter((g) => !g.allMapped).length;

  return (
    <div className="space-y-4">
      <h2 className="text-sm font-semibold">Map columns</h2>
      {(imp.status === "MAPPING" || imp.status === "UPLOADING") && (
        <ImportBatchUpload
          imp={imp}
          onUpdate={onUpdate}
          onRefresh={onRefresh}
          allowAddMore={imp.status === "MAPPING" || imp.status === "UPLOADING"}
        />
      )}
      <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
        {imp.files.length} files · {sheets.length} sheets · {includedSheets.length}{" "}
        included · {totalRows.toLocaleString()} rows
        {groupsNeedingMapping
          ? ` · ${groupsNeedingMapping} group(s) need mapping`
          : ""}
      </p>
      {groups.map((g) => (
        <div
          key={g.id}
          className="rounded-md border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs"
        >
          Same columns: {g.sheetCount} sheets in {g.fileCount} files,{" "}
          {g.rowCount.toLocaleString()} rows
          {g.allMapped ? " · mapped ✓" : " · needs attention ⚠"}
        </div>
      ))}
      {sheets.map((sheet) => {
        const headers = sheet.headers as string[];
        const mapping = sheet.mapping ?? {};
        const mappingOptions = sheet.mappingOptions ?? { dateOrder: "DMY" };
        const statusSamples = new Map<string, string>();
        if (Object.values(mapping).includes("status")) {
          const statusCol = headers.find((h) => mapping[h] === "status");
          if (statusCol) {
            const idx = headers.indexOf(statusCol);
            for (const row of (sheet.sampleRows as string[][]).slice(0, 50)) {
              const v = row[idx]?.trim();
              if (v) statusSamples.set(v, v);
            }
          }
        }
        return (
          <div
            key={sheet.id}
            className="rounded-md border border-zinc-200 p-3"
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">
                  {sheet.fileName} · {sheet.sheetName}
                </p>
                <p className="text-xs text-zinc-500">
                  {sheet.rowCount.toLocaleString()} rows
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={sheet.included}
                  onChange={(e) =>
                    patchSheet(sheet.id, { included: e.target.checked })
                  }
                />
                Include sheet
              </label>
            </div>
            <button
              type="button"
              className="mb-2 text-xs text-zinc-600 hover:underline"
              onClick={() => copyMapping(sheet.id)}
            >
              Copy mapping to sheets with the same headers
            </button>
            <div className="mb-3 flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-2">
                Date format
                <select
                  className="rounded border px-1 py-0.5"
                  value={mappingOptions.dateOrder ?? "DMY"}
                  onChange={(e) =>
                    void patchSheet(sheet.id, {
                      mappingOptions: {
                        ...mappingOptions,
                        dateOrder: e.target.value as "DMY" | "MDY",
                      },
                    })
                  }
                >
                  <option value="DMY">DD/MM (UAE / India)</option>
                  <option value="MDY">MM/DD (US)</option>
                </select>
              </label>
            </div>
            {statusSamples.size ? (
              <div className="mb-3 rounded border border-zinc-200 p-2 text-xs">
                <p className="mb-1 font-medium">Status values (source → target)</p>
                <table className="w-full">
                  <tbody>
                    {[...statusSamples.keys()].map((src) => (
                      <tr key={src}>
                        <td className="py-0.5 pr-2">{src}</td>
                        <td>
                          <select
                            className="w-full rounded border px-1"
                            value={mappingOptions.statusOverrides?.[src] ?? ""}
                            onChange={(e) =>
                              void patchSheet(sheet.id, {
                                mappingOptions: {
                                  ...mappingOptions,
                                  statusOverrides: {
                                    ...mappingOptions.statusOverrides,
                                    [src]: e.target.value,
                                  },
                                },
                              })
                            }
                          >
                            <option value="">Auto-detect</option>
                            {[
                              "NEW",
                              "IN_PROGRESS",
                              "CONTACTED",
                              "REPLIED",
                              "NOT_INTERESTED",
                              "DO_NOT_CONTACT",
                            ].map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-zinc-500">
                  <th className="py-1 pr-2">Source</th>
                  <th className="py-1 pr-2">Samples</th>
                  <th className="py-1">Target</th>
                </tr>
              </thead>
              <tbody>
                {headers.map((header) => {
                  const auto =
                    mapping[header] &&
                    mapping[header] !== MAPPING_IGNORE &&
                    HEADER_ALIAS_MAP[normalizeHeaderLabel(header)] === mapping[header];
                  const samples = (sheet.sampleRows as string[][])
                    .slice(0, 3)
                    .map((row) => row[headers.indexOf(header)] ?? "")
                    .filter(Boolean)
                    .join(", ");
                  return (
                    <tr key={header} className="border-b border-zinc-100">
                      <td className="py-1.5 pr-2 font-medium">
                        {header}
                        {auto ? (
                          <span className="ml-1 text-emerald-600">✓</span>
                        ) : null}
                      </td>
                      <td className="py-1.5 pr-2 text-zinc-500">{samples}</td>
                      <td className="py-1.5">
                        <select
                          className="w-full rounded border border-zinc-300 px-1 py-0.5"
                          value={mapping[header] ?? MAPPING_EXTRA}
                          onChange={(e) => {
                            const value = e.target.value;
                            if (value === "__create_custom__") {
                              setPendingHeader({ sheetId: sheet.id, header, mapping });
                              setCreateFieldOpen(true);
                              return;
                            }
                            void patchSheet(sheet.id, {
                              mapping: { ...mapping, [header]: value },
                            });
                          }}
                        >
                          {optionGroups.map((group) => (
                            <optgroup key={group.label} label={group.label}>
                              {group.options.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={saveTemplate}
          onChange={(e) => setSaveTemplate(e.target.checked)}
        />
        Save as template
        {saveTemplate ? (
          <input
            className="rounded border px-2 py-1 text-sm"
            placeholder="Template name"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
          />
        ) : null}
      </label>

      {validationError ? (
        <p className="text-sm text-red-600">{validationError}</p>
      ) : null}

      {createFieldOpen ? (
        <div className="rounded-md border border-zinc-300 bg-zinc-50 p-3 text-sm">
          <p className="mb-2 font-medium">Create custom field</p>
          <input
            className="mb-2 w-full rounded border px-2 py-1"
            placeholder="Label"
            value={newFieldLabel}
            onChange={(e) => setNewFieldLabel(e.target.value)}
          />
          <select
            className="mb-2 w-full rounded border px-2 py-1"
            value={newFieldType}
            onChange={(e) =>
              setNewFieldType(e.target.value as typeof newFieldType)
            }
          >
            <option value="TEXT">Text</option>
            <option value="NUMBER">Number</option>
            <option value="BOOLEAN">Boolean</option>
            <option value="DATE">Date</option>
            <option value="URL">URL</option>
          </select>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded bg-zinc-900 px-3 py-1 text-white"
              onClick={() => void createCustomField()}
            >
              Save
            </button>
            <button type="button" onClick={() => setCreateFieldOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={continueToReview}
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
      >
        Continue to review
      </button>
    </div>
  );
}

type StagingSummary = {
  new: number;
  merge: number;
  conflicts: number;
  duplicatesInFile: number;
  skipped: number;
  warnings: number;
  total: number;
};

const PROSPECT_REVIEW_FILTERS = [
  { key: "NEW", label: "New prospects" },
  { key: "MERGE", label: "Will update existing" },
  { key: "CONFLICT", label: "Conflicts" },
  { key: "DUPLICATE_IN_IMPORT", label: "Duplicates in file" },
  { key: "SKIPPED", label: "Skipped" },
  { key: "WARNING", label: "Rows with warnings" },
  { key: "POSSIBLE_DUPLICATE", label: "Possible duplicates" },
] as const;

const ORG_REVIEW_FILTERS = [
  { key: "NEW", label: "New organizations" },
  { key: "MERGE", label: "Matched (add domains / fill fields)" },
  { key: "CONFLICT", label: "Domain conflicts" },
  { key: "SKIPPED", label: "Skipped / invalid" },
  { key: "WARNING", label: "Personal email ignored / warnings" },
  { key: "POSSIBLE_DUPLICATE", label: "Possible matches (fuzzy)" },
] as const;

function ReviewStep({
  imp,
  onRefresh,
  onUpdate,
}: {
  imp: ImportDto;
  onRefresh: () => Promise<void>;
  onUpdate: (v: ImportDto) => void;
}) {
  const validating = imp.status === "VALIDATING";
  const [summary, setSummary] = useState<StagingSummary | null>(null);
  const [reviewMeta, setReviewMeta] = useState<{
    newCampaigns?: string[];
    newDomainsForExistingOrgs?: number;
    possibleDuplicateOrganizations?: number;
    linkableProspects?: number;
  } | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<
    Awaited<ReturnType<typeof fetchStagingRows>>["rows"]
  >([]);
  const [rowTotal, setRowTotal] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [assignTo, setAssignTo] = useState("");
  const [conflictRuleField, setConflictRuleField] = useState("title");
  const [conflictRule, setConflictRule] = useState("keep_existing");
  const [enrichAfterImport, setEnrichAfterImport] = useState(false);
  const [linkProspectsByDomain, setLinkProspectsByDomain] = useState(true);
  const [relearnPatterns, setRelearnPatterns] = useState(true);
  const isOrgImport = (imp.type ?? "PROSPECTS") === "ORGANIZATIONS";
  const reviewFilters = isOrgImport ? ORG_REVIEW_FILTERS : PROSPECT_REVIEW_FILTERS;

  const loadSummary = useCallback(async () => {
    const res = await fetch(`/api/imports/${imp.id}/staging/summary`);
    if (!res.ok) return;
    const data = (await res.json()) as { summary: StagingSummary };
    setSummary(data.summary);
  }, [imp.id]);

  useEffect(() => {
    if (imp.status === "REVIEW") {
      void loadSummary();
      void fetch(`/api/imports/${imp.id}/review-meta`)
        .then((r) => r.json())
        .then((d) => setReviewMeta(d))
        .catch(() => {});
    }
  }, [imp.id, imp.status, loadSummary]);

  useEffect(() => {
    void fetch("/api/admin/users")
      .then((r) => r.json())
      .then((d: { users?: { id: string; name: string }[] }) =>
        setUsers(d.users ?? []),
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!filter) return;
    void fetchStagingRows(imp.id, filter, page).then((data) => {
      setRows(data.rows);
      setRowTotal(data.total);
    });
  }, [filter, page, imp.id]);

  async function saveConflictRules() {
    await fetch(`/api/imports/${imp.id}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conflictRules: { [conflictRuleField]: conflictRule },
      }),
    });
  }

  async function applyBulkResolution() {
    await fetch(`/api/imports/${imp.id}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bulkResolution: {
          field: conflictRuleField,
          choice: conflictRule === "use_incoming" ? "incoming" : "existing",
        },
      }),
    });
    if (filter === "CONFLICT") setPage(1);
  }

  async function startImport() {
    await fetch(`/api/imports/${imp.id}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enrichAfterImport: isOrgImport ? false : enrichAfterImport,
        orgImportOptions: isOrgImport
          ? { linkProspectsByDomain, relearnPatterns }
          : undefined,
      }),
    });
    const res = await fetch(`/api/imports/${imp.id}/commit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        defaultAssignedToId: assignTo || null,
      }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { import: ImportDto };
    onUpdate(data.import);
    setConfirmOpen(false);
    await onRefresh();
  }

  if (validating) {
    return (
      <div className="space-y-2">
        <h2 className="text-sm font-semibold">Validating…</h2>
        <ImportLiveProgressPanel live={imp.liveProgress} status={imp.status} />
      </div>
    );
  }

  const s = summary ?? {
    new: imp.newCount ?? 0,
    merge: imp.mergeCount ?? 0,
    conflicts: imp.conflictCount ?? 0,
    duplicatesInFile: imp.duplicateInFileCount ?? 0,
    skipped: imp.skippedCount ?? 0,
    warnings: 0,
    total: imp.totalRows,
  };

  return (
    <div className="space-y-4">
      <h2 className="text-sm font-semibold">Review</h2>
      {!isOrgImport ? <PossibleDuplicatesPanel importId={imp.id} /> : null}
      {reviewMeta?.newCampaigns?.length ? (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Will create {reviewMeta.newCampaigns.length} new campaign
          {reviewMeta.newCampaigns.length === 1 ? "" : "s"}:{" "}
          {reviewMeta.newCampaigns.join(", ")}
        </p>
      ) : null}
      {reviewMeta?.newDomainsForExistingOrgs ? (
        <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          Will add {reviewMeta.newDomainsForExistingOrgs} new domain
          {reviewMeta.newDomainsForExistingOrgs === 1 ? "" : "s"} to existing organizations.
        </p>
      ) : null}
      {reviewMeta?.possibleDuplicateOrganizations ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Possible duplicate organizations: {reviewMeta.possibleDuplicateOrganizations} — review
          under Data → Duplicates → Organizations.
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {reviewFilters.map((card) => {
          const count =
            card.key === "NEW"
              ? s.new
              : card.key === "MERGE"
                ? s.merge
                : card.key === "CONFLICT"
                  ? s.conflicts
                  : card.key === "DUPLICATE_IN_IMPORT"
                    ? s.duplicatesInFile
                    : card.key === "POSSIBLE_DUPLICATE"
                      ? (s as { possibleDuplicates?: number }).possibleDuplicates ??
                        imp.possibleDuplicateCount ??
                        0
                    : card.key === "SKIPPED"
                      ? s.skipped
                      : s.warnings;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setFilter(card.key);
                setPage(1);
              }}
              className={`rounded-md border p-3 text-left text-xs ${
                filter === card.key
                  ? "border-zinc-900 bg-zinc-50"
                  : "border-zinc-200 hover:bg-zinc-50"
              }`}
            >
              <p className="text-lg font-semibold">{count.toLocaleString()}</p>
              <p className="text-zinc-600">{card.label}</p>
            </button>
          );
        })}
      </div>

      {filter ? (
        <div className="overflow-x-auto rounded border border-zinc-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 text-zinc-500">
              <tr>
                <th className="p-2">File</th>
                <th className="p-2">Sheet</th>
                <th className="p-2">Row</th>
                <th className="p-2">Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100">
                  <td className="p-2">{r.fileName}</td>
                  <td className="p-2">{r.sheetName}</td>
                  <td className="p-2">{r.rowNumber}</td>
                  <td className="p-2 text-zinc-600">
                    {r.errors
                      ? JSON.stringify(r.errors)
                      : r.conflicts
                        ? JSON.stringify(r.conflicts)
                        : JSON.stringify(r.normalized)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t p-2 text-xs">
            <span>
              Page {page} · {rowTotal.toLocaleString()} rows
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                className="rounded border px-2 py-1 disabled:opacity-40"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page * 100 >= rowTotal}
                className="rounded border px-2 py-1 disabled:opacity-40"
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 text-sm">
        <a
          className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50"
          href={`/api/imports/${imp.id}/export?kind=errors`}
        >
          Download errors CSV
        </a>
        <a
          className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50"
          href={`/api/imports/${imp.id}/export?kind=skipped`}
        >
          Download skipped CSV
        </a>
        <a
          className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50"
          href={`/api/imports/${imp.id}/export?kind=report`}
        >
          Full validation report
        </a>
      </div>

      {!isOrgImport ? (
        <div className="rounded border border-zinc-200 p-3 text-xs space-y-2">
          <p className="font-medium">Conflict rules (global)</p>
          <div className="flex flex-wrap gap-2">
            <select
              className="rounded border px-2 py-1"
              value={conflictRuleField}
              onChange={(e) => setConflictRuleField(e.target.value)}
            >
              {[
                "firstName",
                "lastName",
                "title",
                "organization",
                "email",
                "linkedinUrl",
              ].map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <select
              className="rounded border px-2 py-1"
              value={conflictRule}
              onChange={(e) => setConflictRule(e.target.value)}
            >
              <option value="keep_existing">Keep existing</option>
              <option value="use_incoming">Use incoming</option>
              <option value="incoming_if_empty">Use incoming if empty</option>
            </select>
            <button
              type="button"
              className="rounded bg-zinc-800 px-2 py-1 text-white"
              onClick={() => void saveConflictRules()}
            >
              Save rule
            </button>
            <button
              type="button"
              className="rounded border px-2 py-1"
              onClick={() => void applyBulkResolution()}
            >
              Apply to all conflicts for field
            </button>
          </div>
        </div>
      ) : null}

      {isOrgImport ? (
        <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={linkProspectsByDomain}
              onChange={(e) => setLinkProspectsByDomain(e.target.checked)}
            />
            Link existing prospects to these organizations by email domain
            {reviewMeta?.linkableProspects != null ? (
              <span className="text-muted-foreground">
                ({reviewMeta.linkableProspects.toLocaleString()} may be linked)
              </span>
            ) : null}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={relearnPatterns}
              onChange={(e) => setRelearnPatterns(e.target.checked)}
            />
            Re-learn email patterns for affected organizations
          </label>
        </div>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm">
            Assign all new prospects to
            <select
              className="rounded border px-2 py-1 text-sm"
              value={assignTo}
              onChange={(e) => setAssignTo(e.target.value)}
            >
              <option value="">—</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enrichAfterImport}
              onChange={(e) => setEnrichAfterImport(e.target.checked)}
            />
            Enrich prospects without email after import
          </label>
        </>
      )}

      <button
        type="button"
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
        onClick={() => setConfirmOpen(true)}
      >
        Start import
      </button>

      {confirmOpen ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
          <p>
            Create <strong>{s.new.toLocaleString()}</strong> prospects, update{" "}
            <strong>{(s.merge + s.conflicts).toLocaleString()}</strong> existing,
            skip <strong>{s.skipped.toLocaleString()}</strong> rows?
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="rounded bg-zinc-900 px-3 py-1.5 text-white text-xs"
              onClick={() => void startImport()}
            >
              Confirm
            </button>
            <button
              type="button"
              className="rounded border px-3 py-1.5 text-xs"
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

async function fetchStagingRows(
  importId: string,
  filter: string,
  page: number,
) {
  const res = await fetch(
    `/api/imports/${importId}/staging/rows?filter=${filter}&page=${page}`,
  );
  return (await res.json()) as {
    rows: {
      id: string;
      fileName: string;
      sheetName: string;
      rowNumber: number;
      normalized: unknown;
      errors: unknown;
      conflicts: unknown;
    }[];
    total: number;
  };
}

function ImportStep({
  imp,
  onRefresh,
}: {
  imp: ImportDto;
  onUpdate: (v: ImportDto) => void;
  onRefresh: () => Promise<void>;
}) {
  async function control(action: "pause" | "resume" | "cancel") {
    await fetch(`/api/imports/${imp.id}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    await onRefresh();
  }

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold">Importing</h2>
      <ImportLiveProgressPanel live={imp.liveProgress} status={imp.status} />
      <div className="flex flex-wrap gap-2">
        {imp.status === "IMPORTING" ? (
          <button
            type="button"
            className="rounded border px-3 py-1.5 text-sm"
            onClick={() => void control("pause")}
          >
            Pause
          </button>
        ) : null}
        {imp.status === "PAUSED" ? (
          <button
            type="button"
            className="rounded border px-3 py-1.5 text-sm"
            onClick={() => void control("resume")}
          >
            Resume
          </button>
        ) : null}
        {imp.status === "IMPORTING" || imp.status === "PAUSED" ? (
          <button
            type="button"
            className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-700"
            onClick={() => void control("cancel")}
          >
            Cancel
          </button>
        ) : null}
      </div>
      {imp.status === "CANCELLED" ? (
        <p className="text-sm text-amber-700">
          Import cancelled. Committed rows remain; you can undo after completion or
          re-run from review.
        </p>
      ) : null}
    </div>
  );
}

function ReportStep({
  imp,
  onRefresh,
  onUpdate,
}: {
  imp: ImportDto;
  onRefresh: () => Promise<void>;
  onUpdate: (v: ImportDto) => void;
}) {
  const [undoName, setUndoName] = useState("");

  async function undo() {
    const res = await fetch(`/api/imports/${imp.id}/undo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmName: undoName }),
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? "Undo failed");
      return;
    }
    const data = (await res.json()) as { import: ImportDto };
    onUpdate(data.import);
    await onRefresh();
  }

  return (
    <div className="space-y-3 text-sm">
      <h2 className="font-semibold">Report</h2>
      <p>Status: {imp.status}</p>
      <ul className="list-inside list-disc text-zinc-600">
        <li>Created: {(imp.newCount ?? 0).toLocaleString()}</li>
        <li>Updated: {((imp.mergeCount ?? 0) + (imp.conflictCount ?? 0)).toLocaleString()}</li>
        <li>Skipped: {(imp.skippedCount ?? 0).toLocaleString()}</li>
        <li>Errors: {(imp.errorCount ?? 0).toLocaleString()}</li>
      </ul>
      <Link
        href={`/prospects?importId=${imp.id}`}
        className="inline-block text-zinc-800 underline"
      >
        View imported prospects
      </Link>
      <a
        className="ml-4 inline-block text-zinc-800 underline"
        href={`/api/imports/${imp.id}/export?kind=errors`}
      >
        Error CSV
      </a>
      {imp.status === "COMPLETED" ? (
        <div className="rounded border border-zinc-200 p-3 space-y-2">
          <p className="text-xs font-medium">Undo this import (admin)</p>
          <input
            className="w-full rounded border px-2 py-1 text-sm"
            placeholder={`Type “${imp.name}” to confirm`}
            value={undoName}
            onChange={(e) => setUndoName(e.target.value)}
          />
          <button
            type="button"
            className="rounded border border-red-300 px-3 py-1.5 text-xs text-red-700"
            onClick={() => void undo()}
          >
            Undo import
          </button>
        </div>
      ) : null}
      {imp.errorMessage ? (
        <p className="text-red-600">{imp.errorMessage}</p>
      ) : null}
    </div>
  );
}