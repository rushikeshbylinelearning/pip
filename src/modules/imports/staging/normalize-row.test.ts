import { describe, expect, it } from "vitest";
import {
  displayProspectNamePart,
  unwrapSpreadsheetCellValue,
} from "./normalize-row";

describe("unwrapSpreadsheetCellValue", () => {
  it("extracts result from formula-cell JSON string", () => {
    expect(
      unwrapSpreadsheetCellValue(
        '{"formula":"","result":"yousef al-yousfi almalki"}',
      ),
    ).toBe("yousef al-yousfi almalki");
  });

  it("extracts result from object cells", () => {
    expect(
      unwrapSpreadsheetCellValue({ formula: "=A1", result: "Julie" }),
    ).toBe("Julie");
  });

  it("leaves normal names unchanged", () => {
    expect(unwrapSpreadsheetCellValue("mary sengati-zimba")).toBe(
      "mary sengati-zimba",
    );
  });

  it("displayProspectNamePart trims wrapped values", () => {
    expect(
      displayProspectNamePart('{"formula":"","result":"timothy"}'),
    ).toBe("timothy");
  });
});