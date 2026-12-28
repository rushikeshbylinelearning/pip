import { describe, expect, it } from "vitest";
import {
  autoMapHeaders,
  MAPPING_EXTRA,
  uniqueSheetHeaders,
} from "./import";

describe("uniqueSheetHeaders", () => {
  it("disambiguates duplicate labels", () => {
    const headers = [
      "First Name",
      "Email",
      "Status",
      "Email",
      "",
    ];
    expect(uniqueSheetHeaders(headers)).toEqual([
      "First Name",
      "Email",
      "Status",
      "Email (2)",
      "Column 5",
    ]);
  });
});

describe("autoMapHeaders with duplicate email columns", () => {
  it("maps the first Email column when headers are unique", () => {
    const headers = uniqueSheetHeaders([
      "First Name",
      "Email",
      "Email",
    ]);
    const mapping = autoMapHeaders(headers);
    expect(mapping.Email).toBe("email");
    expect(mapping["Email (2)"]).toBe(MAPPING_EXTRA);
  });
});