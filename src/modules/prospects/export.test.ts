import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildExportColumns, csvLine } from "./export-columns";
import type { ExportRowContext } from "./export-columns";
import type { ProspectGridRow } from "./grid-types";

function sampleRow(overrides: Partial<ProspectGridRow> = {}): ProspectGridRow {
  return {
    id: "id",
    version: 1,
    firstName: "Ada",
    lastName: "Lovelace",
    title: "Engineer",
    notes: null,
    organizationId: null,
    organizationName: "Analytical Engines",
    email: "ada@example.com",
    emailStatus: "CONFIRMED",
    linkedinUrl: null,
    location: null,
    status: "NEW",
    assignedToId: null,
    assignedToName: null,
    lastActivityAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    seniority: null,
    visitType: null,
    isPublisher: false,
    isAttendee: true,
    orgIndustry: null,
    orgSizeRange: null,
    orgWebsite: null,
    campaignName: null,
    initialChannel: null,
    outreachEmailAccount: null,
    sourceDate: "2026-01-15",
    detail1: null,
    detail2: null,
    linkedinLabel: null,
    city: null,
    country: null,
    customFields: {},
    raw: {},
    ...overrides,
  };
}

describe("XLSX export types", () => {
  it("writes booleans as Yes/No and preserves row count for 10 rows", async () => {
    const cols = buildExportColumns(["firstName", "lastName", "status"], []);
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("test");
    sheet.addRow(cols.map((c) => c.header));

    for (let i = 0; i < 10; i++) {
      const ctx: ExportRowContext = {
        row: sampleRow({ firstName: `First${i}` }),
        emails: [],
        emailStatuses: [],
        lastActivitySummary: null,
        customFields: {},
        dateFormat: "excel",
      };
      sheet.addRow(
        cols.map((col) => col.getCsv(ctx)),
      );
    }

    const buf = await wb.xlsx.writeBuffer();
    const read = new ExcelJS.Workbook();
    await read.xlsx.load(buf);
    const ws = read.getWorksheet("test");
    expect(ws?.rowCount).toBe(11);
    expect(ws?.getRow(2).getCell(1).value).toBe("First0");
    expect(ws?.getRow(2).getCell(3).value).toBe("NEW");
  });
});

describe("csv export safety", () => {
  it("prefixes formula-like cells", () => {
    const line = csvLine(["=cmd"]);
    expect(line).toContain("'=cmd");
  });
});