"use client";

import type { ImportStepProps } from "@/components/imports/import-wizard";
import {
  allSheets,
  includedDataSheets,
  isEmptySheet,
  type ImportDto,
} from "@/components/imports/import-dto";
import { ImportFieldCombobox } from "@/components/imports/import-field-combobox";
import {
  buildMappingOptionGroups,
  fieldLabel,
  type CustomFieldOption,
} from "@/components/imports/import-map-options";
import {
  classifySheetColumns,
  dateColumnHeader,
  dateFormatExample,
  defaultMappingForSheet,
  identicalHeaderGroups,
  mappingSummary,
  previewProspects,
  requiredMappingMessage,
  sheetStatusLabel,
  statusSampleValues,
  type ColumnView,
} from "@/components/imports/import-mapping-logic";
import { ImportWizardFooter } from "@/components/imports/import-wizard-footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/lib/toast";
import {
  type MappingChoice,
  type MappingOptions,
} from "@/modules/prospects/import";
import { useEffect, useMemo, useState, type ReactNode } from "react";

export function ImportMatchStep({
  imp,
  onUpdate,
  onRefresh,
  onGoToStep,
}: ImportStepProps) {
  const importType = imp.type ?? "PROSPECTS";
  const sheets = allSheets(imp);
  const dataSheets = sheets.filter((s) => !isEmptySheet(s));
  const emptySheets = sheets.filter((s) => isEmptySheet(s));
  const included = includedDataSheets(imp);
  const similarGroups = identicalHeaderGroups(included);

  const [activeSheetId, setActiveSheetId] = useState(included[0]?.id ?? dataSheets[0]?.id ?? "");
  const [showSkipped, setShowSkipped] = useState(false);
  const [customFields, setCustomFields] = useState<CustomFieldOption[]>([]);
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("Similar files");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matchedOpen, setMatchedOpen] = useState(false);
  const [extraOpen, setExtraOpen] = useState(false);
  const [emptyOpen, setEmptyOpen] = useState(false);
  const [editingMatched, setEditingMatched] = useState<string | null>(null);
  const [sameMatching, setSameMatching] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [pendingHeader, setPendingHeader] = useState<string | null>(null);
  const [defaultsApplied, setDefaultsApplied] = useState(false);

  const activeSheet =
    sheets.find((s) => s.id === activeSheetId) ?? included[0] ?? dataSheets[0] ?? null;

  useEffect(() => {
    void fetch("/api/custom-fields")
      .then((r) => r.json())
      .then((d: { fields: CustomFieldOption[] }) => setCustomFields(d.fields ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!included.length) return;
    if (!included.some((s) => s.id === activeSheetId)) {
      setActiveSheetId(included[0]!.id);
    }
  }, [activeSheetId, included]);

  useEffect(() => {
    if (defaultsApplied || !sheets.length) return;
    let cancelled = false;
    setDefaultsApplied(true);
    async function applyDefaults() {
      for (const sheet of allSheets(imp)) {
        if (isEmptySheet(sheet)) continue;
        const next = defaultMappingForSheet(sheet, importType);
        const current = sheet.mapping ?? {};
        const changed = sheet.headers.some((h) => next[h] !== current[h]);
        if (!changed) continue;
        await fetch(`/api/imports/${imp.id}/sheets/${sheet.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mapping: next }),
        });
      }
      if (!cancelled) {
        await onRefresh();
      }
    }
    void applyDefaults();
    return () => {
      cancelled = true;
    };
  }, [defaultsApplied, imp, importType, onRefresh, sheets.length]);

  const optionGroups = useMemo(
    () => buildMappingOptionGroups(customFields, importType),
    [customFields, importType],
  );

  async function patchSheet(
    sheetId: string,
    data: {
      mapping?: Record<string, string>;
      mappingOptions?: MappingOptions;
      included?: boolean;
    },
  ) {
    const res = await fetch(`/api/imports/${imp.id}/sheets/${sheetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      toast.error("Could not save that change");
      return;
    }
    if (sameMatching && data.mapping && activeSheet) {
      const group = similarGroups.find((g) => g.some((s) => s.id === sheetId));
      if (group) {
        await fetch(`/api/imports/${imp.id}/sheets/${sheetId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
      }
    }
    await onRefresh();
  }

  async function startOver() {
    if (!activeSheet) return;
    const mapping = defaultMappingForSheet(
      { ...activeSheet, mapping: null },
      importType,
    );
    await patchSheet(activeSheet.id, { mapping });
    toast.success("Matching started over");
  }

  const columns = activeSheet ? classifySheetColumns(activeSheet, importType) : [];
  const summary = mappingSummary(columns);
  const required = included
    .map((sheet) => ({ sheet, result: requiredMappingMessage(sheet, importType) }))
    .find((item) => !item.result.ok);
  const needsCheckLeft = included.some((sheet) =>
    classifySheetColumns(sheet, importType).some((c) => c.bucket === "needs_check"),
  );

  async function continueToCheck() {
    setError(null);
    if (required && !required.result.ok) {
      setError(required.result.message);
      setActiveSheetId(required.sheet.id);
      document.getElementById("match-required")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    setBusy(true);
    try {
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
        setError(err.error ?? "Could not check this file");
        return;
      }
      const data = (await res.json()) as { import: ImportDto };
      if (data.import) onUpdate(data.import);
      await onRefresh();
      onGoToStep(2);
    } finally {
      setBusy(false);
    }
  }

  async function createCustomField() {
    if (!activeSheet || !pendingHeader) return;
    const res = await fetch("/api/custom-fields", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: newFieldLabel, type: "TEXT" }),
    });
    if (!res.ok) {
      toast.error("Could not create that field");
      return;
    }
    const data = (await res.json()) as { field: CustomFieldOption };
    setCustomFields((prev) => [...prev, data.field]);
    await patchSheet(activeSheet.id, {
      mapping: {
        ...(activeSheet.mapping ?? {}),
        [pendingHeader]: `custom:${data.field.key}`,
      },
    });
    setCreateOpen(false);
    setNewFieldLabel("");
    setPendingHeader(null);
  }

  if (!sheets.length) {
    return (
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Match your columns</h2>
        <p className="text-sm text-muted-foreground">
          {imp.files.length
            ? "Still reading the file. Columns will appear here in a moment."
            : "Upload a file first."}
        </p>
        <ImportWizardFooter onBack={() => onGoToStep(0)} />
      </div>
    );
  }

  const fileLine = fileSummary(imp);
  const preview = activeSheet ? previewProspects(activeSheet) : [];
  const dateHeader = activeSheet ? dateColumnHeader(activeSheet) : null;
  const statusValues = activeSheet ? statusSampleValues(activeSheet) : [];
  const mappingOptions = activeSheet?.mappingOptions ?? { dateOrder: "DMY" };
  const usedBy: Record<string, string> = {};
  if (activeSheet) {
    for (const column of columns) {
      if (
        column.choice !== "__extra__" &&
        column.choice !== "__ignore__" &&
        !usedBy[column.choice]
      ) {
        usedBy[column.choice] = column.displayName;
      }
    }
  }

  const needsCheck = columns.filter((c) => c.bucket === "needs_check");
  const matched = columns.filter((c) => c.bucket === "matched");
  const extra = columns.filter((c) => c.bucket === "extra");
  const empty = columns.filter((c) => c.bucket === "empty");
  const showSheetList = included.length > 1;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Match your columns</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          We matched most columns for you. Just check the ones that need attention.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p>{fileLine}</p>
        <button
          type="button"
          className="text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onGoToStep(0)}
        >
          Change files
        </button>
      </div>

      {imp.savedMatchingName ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          <p>We used your saved matching: {imp.savedMatchingName}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void startOver()}>
            Start over
          </Button>
        </div>
      ) : null}

      <p className="text-sm" aria-live="polite">
        {summary.text}
      </p>

      {similarGroups.length ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={sameMatching}
            onChange={(e) => setSameMatching(e.target.checked)}
          />
          Use the same matching for all {similarGroups[0]!.length} similar sheets
        </label>
      ) : null}

      <div className={showSheetList ? "grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]" : ""}>
        {showSheetList ? (
          <ul className="space-y-1" aria-label="Sheets">
            {included.map((sheet) => {
              const status = sheetStatusLabel(sheet, importType);
              return (
                <li key={sheet.id}>
                  <button
                    type="button"
                    onClick={() => setActiveSheetId(sheet.id)}
                    className={`w-full rounded-md border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      sheet.id === activeSheet?.id
                        ? "border-primary bg-primary/5"
                        : "border-border"
                    }`}
                  >
                    <span className="block font-medium">{sheet.sheetName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {sheet.rowCount.toLocaleString()} rows · {status}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        <div className="min-w-0 space-y-4">
          {activeSheet && !isEmptySheet(activeSheet) && activeSheet.included ? (
            <>
              <ColumnSection
                title="Needs your check"
                tone="amber"
                open
                columns={needsCheck}
                emptyText="Nothing needs a check on this sheet."
                optionGroups={optionGroups}
                customFields={customFields}
                usedBy={usedBy}
                dateHeader={dateHeader}
                dateOrder={mappingOptions.dateOrder ?? "DMY"}
                sampleDate={
                  dateHeader
                    ? columns.find((c) => c.header === dateHeader)?.samples[0]
                    : undefined
                }
                onDateOrder={(order) =>
                  void patchSheet(activeSheet.id, {
                    mappingOptions: { ...mappingOptions, dateOrder: order },
                  })
                }
                onChange={(header, choice) =>
                  void patchSheet(activeSheet.id, {
                    mapping: { ...(activeSheet.mapping ?? {}), [header]: choice },
                  })
                }
                onCreateField={(header) => {
                  setPendingHeader(header);
                  setCreateOpen(true);
                }}
                onConfirmSuggestion={(column) => {
                  if (!column.suggestion) return;
                  void patchSheet(activeSheet.id, {
                    mapping: {
                      ...(activeSheet.mapping ?? {}),
                      [column.header]: column.suggestion,
                    },
                  });
                }}
              />

              <CollapsedSection
                title="Matched automatically"
                open={matchedOpen}
                onToggle={() => setMatchedOpen((v) => !v)}
                actionLabel={matchedOpen ? "Hide" : "Edit"}
              >
                {matchedOpen ? (
                  <ColumnSection
                    title=""
                    columns={
                      editingMatched
                        ? matched.filter((c) => c.header === editingMatched)
                        : matched
                    }
                    optionGroups={optionGroups}
                    customFields={customFields}
                    usedBy={usedBy}
                    dateHeader={dateHeader}
                    dateOrder={mappingOptions.dateOrder ?? "DMY"}
                    sampleDate={
                      dateHeader
                        ? columns.find((c) => c.header === dateHeader)?.samples[0]
                        : undefined
                    }
                    onDateOrder={(order) =>
                      void patchSheet(activeSheet.id, {
                        mappingOptions: { ...mappingOptions, dateOrder: order },
                      })
                    }
                    onChange={(header, choice) =>
                      void patchSheet(activeSheet.id, {
                        mapping: { ...(activeSheet.mapping ?? {}), [header]: choice },
                      })
                    }
                    onCreateField={(header) => {
                      setPendingHeader(header);
                      setCreateOpen(true);
                    }}
                  />
                ) : (
                  <ul className="space-y-1 text-sm">
                    {matched.map((column) => (
                      <li key={column.header} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span>
                            {column.displayName} → {fieldLabel(column.choice, customFields)}
                          </span>
                          <button
                            type="button"
                            className="text-xs text-primary underline-offset-4 hover:underline"
                            onClick={() => {
                              setMatchedOpen(true);
                              setEditingMatched(column.header);
                            }}
                          >
                            Edit
                          </button>
                        </div>
                        {dateHeader === column.header && column.samples[0] ? (
                          <DateFormatControl
                            sample={column.samples[0]}
                            order={mappingOptions.dateOrder ?? "DMY"}
                            onChange={(order) =>
                              void patchSheet(activeSheet.id, {
                                mappingOptions: { ...mappingOptions, dateOrder: order },
                              })
                            }
                          />
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </CollapsedSection>

              <CollapsedSection
                title="Saved as extra information"
                open={extraOpen}
                onToggle={() => setExtraOpen((v) => !v)}
              >
                <p className="mb-2 text-sm text-muted-foreground">
                  Nothing is lost. You can see these on each prospect.
                </p>
                {extraOpen ? (
                  <ColumnSection
                    title=""
                    columns={extra}
                    optionGroups={optionGroups}
                    customFields={customFields}
                    usedBy={usedBy}
                    onChange={(header, choice) =>
                      void patchSheet(activeSheet.id, {
                        mapping: { ...(activeSheet.mapping ?? {}), [header]: choice },
                      })
                    }
                    onCreateField={(header) => {
                      setPendingHeader(header);
                      setCreateOpen(true);
                    }}
                  />
                ) : (
                  <ul className="text-sm text-muted-foreground">
                    {extra.map((column) => (
                      <li key={column.header}>{column.displayName}</li>
                    ))}
                  </ul>
                )}
              </CollapsedSection>

              <CollapsedSection
                title="Empty columns"
                open={emptyOpen}
                onToggle={() => setEmptyOpen((v) => !v)}
              >
                {emptyOpen ? (
                  <ColumnSection
                    title=""
                    columns={empty}
                    optionGroups={optionGroups}
                    customFields={customFields}
                    usedBy={usedBy}
                    onChange={(header, choice) =>
                      void patchSheet(activeSheet.id, {
                        mapping: { ...(activeSheet.mapping ?? {}), [header]: choice },
                      })
                    }
                    onCreateField={(header) => {
                      setPendingHeader(header);
                      setCreateOpen(true);
                    }}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {empty.length
                      ? `${empty.length} empty column${empty.length === 1 ? "" : "s"} skipped`
                      : "No empty columns"}
                  </p>
                )}
              </CollapsedSection>

              {statusValues.length ? (
                <div className="rounded-md border border-border p-3">
                  <p className="mb-2 text-sm font-medium">Match status values</p>
                  <div className="space-y-2">
                    {statusValues.map((value) => (
                      <label key={value} className="grid gap-1 text-sm sm:grid-cols-2">
                        <span>{value}</span>
                        <select
                          className="rounded-md border border-input bg-background px-2 py-1"
                          value={mappingOptions.statusOverrides?.[value] ?? ""}
                          onChange={(e) =>
                            void patchSheet(activeSheet.id, {
                              mappingOptions: {
                                ...mappingOptions,
                                statusOverrides: {
                                  ...mappingOptions.statusOverrides,
                                  [value]: e.target.value,
                                },
                              },
                            })
                          }
                        >
                          <option value="">Let us match it</option>
                          <option value="NEW">New</option>
                          <option value="IN_PROGRESS">In progress</option>
                          <option value="CONTACTED">Contacted</option>
                          <option value="REPLIED">Replied</option>
                          <option value="NOT_INTERESTED">Not interested</option>
                          <option value="DO_NOT_CONTACT">Do not contact</option>
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="rounded-md border border-border p-3">
                <p className="mb-2 text-sm font-medium">How your data will look</p>
                {preview.length ? (
                  <div className="grid gap-2 sm:grid-cols-3">
                    {preview.map((card, idx) => (
                      <article
                        key={`${card.email}-${idx}`}
                        className="rounded-md border border-border bg-muted/20 p-3 text-sm"
                      >
                        <p className="font-medium">{card.name}</p>
                        {card.title ? <p className="text-muted-foreground">{card.title}</p> : null}
                        {card.company ? <p>{card.company}</p> : null}
                        {card.email ? <p className="truncate">{card.email}</p> : null}
                        {card.campaign ? (
                          <p className="text-xs text-muted-foreground">{card.campaign}</p>
                        ) : null}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No sample rows to preview.</p>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              This sheet has no rows, so there is nothing to match.
            </p>
          )}
        </div>
      </div>

      {emptySheets.length ? (
        <div className="rounded-md border border-border px-3 py-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              {emptySheets.length} empty sheet{emptySheets.length === 1 ? "" : "s"} skipped:{" "}
              {emptySheets.map((s) => s.sheetName).join(", ")}
            </p>
            <button
              type="button"
              className="text-primary underline-offset-4 hover:underline"
              onClick={() => setShowSkipped((v) => !v)}
            >
              {showSkipped ? "Hide" : "Show"}
            </button>
          </div>
          {showSkipped ? (
            <ul className="mt-2 space-y-2">
              {emptySheets.map((sheet) => (
                <li key={sheet.id} className="flex items-center justify-between gap-2">
                  <span>
                    {sheet.fileName} · {sheet.sheetName} · {sheet.rowCount} rows
                  </span>
                  {sheet.rowCount > 0 ? (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={sheet.included}
                        onChange={(e) =>
                          void patchSheet(sheet.id, { included: e.target.checked })
                        }
                      />
                      Include sheet
                    </label>
                  ) : (
                    <span className="text-muted-foreground">Skipped</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {dataSheets.some((s) => !s.included && s.rowCount > 0) ? (
        <div className="rounded-md border border-border px-3 py-2 text-sm">
          <p className="mb-2 font-medium">Sheets left out</p>
          {dataSheets
            .filter((s) => !s.included)
            .map((sheet) => (
              <label key={sheet.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={sheet.included}
                  onChange={(e) =>
                    void patchSheet(sheet.id, { included: e.target.checked })
                  }
                />
                Include {sheet.sheetName} ({sheet.rowCount.toLocaleString()} rows)
              </label>
            ))}
        </div>
      ) : null}

      {createOpen ? (
        <div className="rounded-md border border-border p-3">
          <p className="mb-2 text-sm font-medium">Create a new field</p>
          <Input
            value={newFieldLabel}
            onChange={(e) => setNewFieldLabel(e.target.value)}
            placeholder="Field name"
            aria-label="New field name"
          />
          <div className="mt-2 flex gap-2">
            <Button type="button" onClick={() => void createCustomField()}>
              Save field
            </Button>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <ImportWizardFooter
        onBack={() => onGoToStep(0)}
        primaryLabel="Continue"
        onPrimary={() => void continueToCheck()}
        primaryDisabled={Boolean(required) || !included.length}
        primaryBusy={busy}
        hint={
          required && !required.result.ok ? (
            <p id="match-required" className="text-destructive">
              {required.result.message}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  setActiveSheetId(required.sheet.id);
                  document
                    .getElementById("needs-check")
                    ?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                Go to that sheet
              </button>
            </p>
          ) : needsCheckLeft ? (
            <p className="text-amber-800">One or more columns still need your check.</p>
          ) : error ? (
            <p className="text-destructive">{error}</p>
          ) : null
        }
        extra={
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={saveTemplate}
              onChange={(e) => setSaveTemplate(e.target.checked)}
            />
            Remember this for similar files
            {saveTemplate ? (
              <Input
                className="h-8 w-48"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                aria-label="Saved matching name"
              />
            ) : null}
          </label>
        }
      />
    </div>
  );
}

function fileSummary(imp: ImportDto) {
  const sheets = includedDataSheets(imp);
  const rows = sheets.reduce((n, s) => n + s.rowCount, 0);
  if (imp.files.length === 1) {
    return `${imp.files[0]!.originalName} · ${rows.toLocaleString()} rows`;
  }
  return `${imp.files.length} files · ${rows.toLocaleString()} rows`;
}

function CollapsedSection({
  title,
  open,
  onToggle,
  actionLabel,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  actionLabel?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-md border border-border p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <button
          type="button"
          className="text-xs text-primary underline-offset-4 hover:underline"
          onClick={onToggle}
          aria-expanded={open}
        >
          {actionLabel ?? (open ? "Hide" : "Show")}
        </button>
      </div>
      {children}
    </section>
  );
}

function ColumnSection({
  title,
  tone,
  open = true,
  columns,
  emptyText,
  optionGroups,
  customFields,
  usedBy,
  dateHeader,
  dateOrder,
  sampleDate,
  onDateOrder,
  onChange,
  onCreateField,
  onConfirmSuggestion,
}: {
  title: string;
  tone?: "amber";
  open?: boolean;
  columns: ColumnView[];
  emptyText?: string;
  optionGroups: ReturnType<typeof buildMappingOptionGroups>;
  customFields: CustomFieldOption[];
  usedBy: Record<string, string>;
  dateHeader?: string | null;
  dateOrder?: "DMY" | "MDY";
  sampleDate?: string;
  onDateOrder?: (order: "DMY" | "MDY") => void;
  onChange: (header: string, choice: MappingChoice) => void;
  onCreateField: (header: string) => void;
  onConfirmSuggestion?: (column: ColumnView) => void;
}) {
  if (!open) return null;
  return (
    <section
      id={title === "Needs your check" ? "needs-check" : undefined}
      className={`rounded-md border p-3 ${
        tone === "amber" ? "border-amber-300 bg-amber-50/60" : "border-border"
      }`}
    >
      {title ? <h3 className="mb-2 text-sm font-medium">{title}</h3> : null}
      {!columns.length ? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="space-y-3">
          {columns.map((column) => (
            <div
              key={column.header}
              className="grid items-start gap-2 md:grid-cols-[minmax(0,1.3fr)_auto_minmax(12rem,1fr)]"
            >
              <div>
                <p className="text-sm font-medium">{column.displayName}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {column.samples.map((sample) => (
                    <span
                      key={sample}
                      title={sample}
                      className="max-w-[10rem] truncate rounded-full border border-border bg-background px-2 py-0.5 text-xs"
                    >
                      {sample}
                    </span>
                  ))}
                </div>
                {column.suggestionReason ? (
                  <p className="mt-1 text-xs text-amber-900">{column.suggestionReason}</p>
                ) : null}
                {column.duplicateOf ? (
                  <p className="mt-1 text-xs text-amber-900">
                    This field is already used by {column.duplicateOf}.
                  </p>
                ) : null}
                {dateHeader === column.header && sampleDate && onDateOrder ? (
                  <DateFormatControl
                    sample={sampleDate}
                    order={dateOrder ?? "DMY"}
                    onChange={onDateOrder}
                  />
                ) : null}
                {column.suggestion && onConfirmSuggestion ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    onClick={() => onConfirmSuggestion(column)}
                  >
                    Use Email account used
                  </Button>
                ) : null}
              </div>
              <span className="hidden pt-2 text-muted-foreground md:inline" aria-hidden>
                →
              </span>
              <div>
                <label className="sr-only" htmlFor={`save-as-${column.header}`}>
                  Save {column.displayName} as
                </label>
                <ImportFieldCombobox
                  id={`save-as-${column.header}`}
                  value={column.choice}
                  groups={optionGroups}
                  customFields={customFields}
                  usedBy={usedBy}
                  suggestions={[
                    ...(column.suggestion ? [column.suggestion] : []),
                    column.choice,
                  ]}
                  onChange={(choice) => onChange(column.header, choice)}
                  onCreateField={() => onCreateField(column.header)}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DateFormatControl({
  sample,
  order,
  onChange,
}: {
  sample: string;
  order: "DMY" | "MDY";
  onChange: (order: "DMY" | "MDY") => void;
}) {
  const example = dateFormatExample(sample, order);
  return (
    <div className="mt-2 space-y-1 text-xs">
      <label className="flex flex-wrap items-center gap-2">
        Date format
        <select
          className="rounded-md border border-input bg-background px-2 py-1"
          value={order}
          onChange={(e) => onChange(e.target.value as "DMY" | "MDY")}
        >
          <option value="DMY">Day / month / year</option>
          <option value="MDY">Month / day / year</option>
        </select>
      </label>
      <p>{example.label}</p>
      {!example.ok && example.otherOrder ? (
        <button
          type="button"
          className="text-primary underline"
          onClick={() => onChange(example.otherOrder!)}
        >
          Try {example.otherOrder === "DMY" ? "day / month / year" : "month / day / year"}
        </button>
      ) : null}
    </div>
  );
}
