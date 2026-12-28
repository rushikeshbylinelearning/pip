import type { ProspectGridRow } from "./grid-types";
import { escapeCsvCell } from "@/lib/csv-export";

export type ExportColumnDef = {
  id: string;
  header: string;
  group: "prospect" | "org" | "email" | "activity" | "custom";
  getCsv: (ctx: ExportRowContext) => string;
  getExcel?: (ctx: ExportRowContext) => string | number | boolean | Date | null;
  width?: number;
};

export type ExportRowContext = {
  row: ProspectGridRow;
  emails: string[];
  emailStatuses: string[];
  lastActivitySummary: string | null;
  customFields: Record<string, unknown>;
  dateFormat: "iso" | "excel";
};

const BASE_COLUMNS: ExportColumnDef[] = [
  { id: "firstName", header: "First name", group: "prospect", getCsv: (c) => c.row.firstName },
  { id: "lastName", header: "Last name", group: "prospect", getCsv: (c) => c.row.lastName },
  { id: "title", header: "Title", group: "prospect", getCsv: (c) => c.row.title ?? "" },
  { id: "seniority", header: "Seniority", group: "prospect", getCsv: (c) => c.row.seniority ?? "" },
  { id: "status", header: "Status", group: "prospect", getCsv: (c) => c.row.status },
  {
    id: "organizationName",
    header: "Organization",
    group: "org",
    getCsv: (c) => c.row.organizationName ?? "",
  },
  { id: "orgIndustry", header: "Industry", group: "org", getCsv: (c) => c.row.orgIndustry ?? "" },
  {
    id: "orgSizeRange",
    header: "Company size",
    group: "org",
    getCsv: (c) => c.row.orgSizeRange ?? "",
  },
  { id: "orgWebsite", header: "Website", group: "org", getCsv: (c) => c.row.orgWebsite ?? "" },
  {
    id: "orgGroupName",
    header: "Group",
    group: "org",
    getCsv: (c) => c.row.orgGroupName ?? "",
  },
  {
    id: "orgDomains",
    header: "Org domains",
    group: "org",
    getCsv: (c) => c.row.orgDomains ?? "",
  },
  { id: "email", header: "Primary email", group: "email", getCsv: (c) => c.row.email ?? "" },
  {
    id: "emailStatus",
    header: "Email status",
    group: "email",
    getCsv: (c) => c.row.emailStatus ?? "",
  },
  { id: "linkedinUrl", header: "LinkedIn", group: "prospect", getCsv: (c) => c.row.linkedinUrl ?? "" },
  { id: "location", header: "Location", group: "prospect", getCsv: (c) => c.row.location ?? "" },
  { id: "city", header: "City", group: "prospect", getCsv: (c) => c.row.city ?? "" },
  { id: "country", header: "Country", group: "prospect", getCsv: (c) => c.row.country ?? "" },
  {
    id: "assignedToName",
    header: "Assigned to",
    group: "prospect",
    getCsv: (c) => c.row.assignedToName ?? "",
  },
  { id: "notes", header: "Notes", group: "prospect", getCsv: (c) => c.row.notes ?? "" },
  {
    id: "lastActivityAt",
    header: "Last activity",
    group: "activity",
    getCsv: (c) => c.row.lastActivityAt ?? "",
  },
];

export function buildExportColumns(
  columnIds: string[],
  customFieldKeys: { key: string; label: string }[],
): ExportColumnDef[] {
  const map = new Map<string, ExportColumnDef>();
  for (const c of BASE_COLUMNS) map.set(c.id, c);
  for (const cf of customFieldKeys) {
    map.set(`custom:${cf.key}`, {
      id: `custom:${cf.key}`,
      header: cf.label,
      group: "custom",
      getCsv: (ctx) => String(ctx.customFields[cf.key] ?? ""),
    });
  }
  for (let i = 1; i <= 5; i++) {
    map.set(`email${i}`, {
      id: `email${i}`,
      header: `Email ${i}`,
      group: "email",
      getCsv: (c) => c.emails[i - 1] ?? "",
    });
    map.set(`email${i}Status`, {
      id: `email${i}Status`,
      header: `Email ${i} status`,
      group: "email",
      getCsv: (c) => c.emailStatuses[i - 1] ?? "",
    });
  }
  map.set("lastActivitySummary", {
    id: "lastActivitySummary",
    header: "Last activity summary",
    group: "activity",
    getCsv: (c) => c.lastActivitySummary ?? "",
  });

  return columnIds.map((id) => map.get(id)).filter((c): c is ExportColumnDef => !!c);
}

export function listExportColumnCatalog(
  customFieldKeys: { key: string; label: string }[],
): { id: string; header: string; group: ExportColumnDef["group"] }[] {
  const custom = customFieldKeys.map((cf) => ({
    id: `custom:${cf.key}`,
    header: cf.label,
    group: "custom" as const,
  }));
  const emails = Array.from({ length: 5 }, (_, i) => {
    const n = i + 1;
    return [
      { id: `email${n}`, header: `Email ${n}`, group: "email" as const },
      {
        id: `email${n}Status`,
        header: `Email ${n} status`,
        group: "email" as const,
      },
    ];
  }).flat();
  return [
    ...BASE_COLUMNS.map((c) => ({ id: c.id, header: c.header, group: c.group })),
    ...emails,
    { id: "lastActivitySummary", header: "Last activity summary", group: "activity" as const },
    ...custom,
  ];
}

export function defaultVisibleColumnIds(): string[] {
  return [
    "firstName",
    "lastName",
    "title",
    "organizationName",
    "email",
    "emailStatus",
    "status",
    "assignedToName",
    "linkedinUrl",
    "lastActivityAt",
  ];
}

export function csvLine(cells: string[]): string {
  return cells.map((c) => escapeCsvCell(c)).join(",") + "\n";
}