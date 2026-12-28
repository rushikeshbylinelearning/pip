import { describe, expect, it } from "vitest";
import {
  mapImportStatus,
  parseAddressParts,
  parseCompanySizeRange,
  parseImportBoolean,
  parseImportDate,
  parseLinkedInImportValue,
  parseWebsiteToDomain,
} from "./import-transforms";

describe("parseImportBoolean", () => {
  it("parses yes/no variants", () => {
    expect(parseImportBoolean("YES").value).toBe(true);
    expect(parseImportBoolean("n").value).toBe(false);
    expect(parseImportBoolean("").value).toBeNull();
    expect(parseImportBoolean("maybe").warning).toBeTruthy();
  });
});

describe("parseLinkedInImportValue", () => {
  it("detects URL vs label", () => {
    const url = parseLinkedInImportValue("https://linkedin.com/in/jane-doe");
    expect(url.linkedinUrl).toContain("linkedin.com");
    const label = parseLinkedInImportValue("Jane Doe | LinkedIn");
    expect(label.linkedinLabel).toBe("Jane Doe | LinkedIn");
    expect(label.warning).toMatch(/page title/);
  });
});

describe("parseWebsiteToDomain", () => {
  it("derives domain and skips linkedin", () => {
    const ok = parseWebsiteToDomain("https://www.acme.com/about");
    expect(ok.domain).toBe("acme.com");
    const bad = parseWebsiteToDomain("https://linkedin.com/company/x");
    expect(bad.domain).toBeNull();
  });
});

describe("mapImportStatus", () => {
  it("maps CRM strings to enum", () => {
    expect(mapImportStatus("contacted").status).toBe("CONTACTED");
    expect(mapImportStatus("DNC").status).toBe("DO_NOT_CONTACT");
    expect(mapImportStatus("weird").rawStatus).toBe("weird");
  });
});

describe("parseImportDate", () => {
  it("parses Excel serial and DMY", () => {
    const serial = parseImportDate("45292");
    expect(serial.date).toBeTruthy();
    const dmy = parseImportDate("23/12/2026", "DMY");
    expect(dmy.date?.getUTCDate()).toBe(23);
    const mon = parseImportDate("23-Dec-2026");
    expect(mon.date?.getUTCFullYear()).toBe(2026);
  });
});

describe("parseCompanySizeRange", () => {
  it("parses ranges and singles", () => {
    expect(parseCompanySizeRange("5k-10k")).toMatchObject({
      sizeMin: 5000,
      sizeMax: 10000,
    });
    expect(parseCompanySizeRange("591")).toMatchObject({
      sizeMin: 591,
      sizeMax: 591,
    });
  });
});

describe("parseAddressParts", () => {
  it("extracts city and country", () => {
    const parts = parseAddressParts("Office 12, Dubai, UAE", {});
    expect(parts.country).toBe("United Arab Emirates");
    expect(parts.city).toBe("Dubai");
  });
});