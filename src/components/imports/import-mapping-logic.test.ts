import { describe, expect, it } from "vitest";
import {
  classifySheetColumns,
  detectSenderEmailColumn,
  displayColumnName,
  mappingSummary,
  previewProspects,
} from "./import-mapping-logic";
import type { ImportSheetDto } from "./import-dto";

const metro: ImportSheetDto = {
  id: "sheet-1",
  sheetName: "Metro_US",
  headers: [
    "First Name",
    "Last Name",
    "Full Name",
    "Title",
    "Company",
    "Person Linkedin Url",
    "Location",
    "Email",
    "Status",
    "Notes",
    "Campaign Name",
    "Date",
    "Email (2)",
    "Column 14",
  ],
  rowCount: 1365,
  sampleRows: [
    [
      "Steven",
      "Oliver",
      "Steven Oliver",
      "Assistant Director for Learning Communities",
      "University of Washington",
      "http://www.linkedin.com/in/steven-thurston-oliver-1b00016",
      "Seattle, Washington, United States",
      "soliver@washington.edu",
      "",
      "",
      "Scholario_Nov_Week3_US",
      "18-11-2026",
      "harshal@scholariolearning.com",
      "",
    ],
    [
      "Amanda",
      "Bates",
      "Amanda Bates",
      "Director",
      "KIPP Texas Public Schools",
      "",
      "Austin",
      "amanda.bates@kipptexas.org",
      "",
      "",
      "Scholario_Nov_Week3_US",
      "20-11-2026",
      "harshal@scholariolearning.com",
      "",
    ],
    [
      "Jan",
      "John",
      "Jan John",
      "Director",
      "Austin ISD",
      "",
      "Austin",
      "jan.john@austinisd.org",
      "",
      "",
      "Scholario_Nov_Week3_US",
      "21-11-2026",
      "anushka.s@scholariolearning.com",
      "",
    ],
    [
      "Pat",
      "Lee",
      "Pat Lee",
      "Teacher",
      "Lincoln High",
      "",
      "Seattle",
      "pat.lee@lincoln.edu",
      "",
      "",
      "Scholario_Nov_Week3_US",
      "22-11-2026",
      "harshal@scholariolearning.com",
      "",
    ],
    [
      "Sam",
      "Ng",
      "Sam Ng",
      "Teacher",
      "Lincoln High",
      "",
      "Seattle",
      "sam.ng@lincoln.edu",
      "",
      "",
      "Scholario_Nov_Week3_US",
      "23-11-2026",
      "harshal@scholariolearning.com",
      "",
    ],
  ],
  mapping: {
    "First Name": "firstName",
    "Last Name": "lastName",
    "Full Name": "fullName",
    Title: "title",
    Company: "org.organization",
    "Person Linkedin Url": "linkedinUrl",
    Location: "location",
    Email: "email",
    Status: "status",
    Notes: "notes",
    "Campaign Name": "campaignName",
    Date: "sourceDate",
    "Email (2)": "__extra__",
    "Column 14": "__extra__",
  },
  included: true,
};

describe("import mapping view logic", () => {
  it("flags the repeated sender email and skips the unnamed empty column", () => {
    const sender = detectSenderEmailColumn(metro);
    expect(sender?.header).toBe("Email (2)");
    const columns = classifySheetColumns(metro);
    expect(columns.find((c) => c.header === "Email (2)")?.bucket).toBe("needs_check");
    expect(columns.find((c) => c.header === "Email (2)")?.suggestion).toBe(
      "outreachEmailAccount",
    );
    expect(columns.find((c) => c.header === "Column 14")?.bucket).toBe("empty");
    expect(displayColumnName("Column 14", 13)).toBe("Unnamed column (column 14)");
    const summary = mappingSummary(columns);
    expect(summary.needsCheck).toBe(1);
    expect(summary.empty).toBe(3);
    expect(summary.matched).toBe(10);
  });

  it("previews Steven Oliver at University of Washington", () => {
    const preview = previewProspects(metro);
    expect(preview[0]?.name).toBe("Steven Oliver");
    expect(preview[0]?.company).toBe("University of Washington");
  });
});
