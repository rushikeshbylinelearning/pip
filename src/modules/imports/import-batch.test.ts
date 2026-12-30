import { describe, expect, it } from "vitest";
import { extnameLower, validateFileRegistration } from "./files";
import { headerOverlapRatio } from "./mapping-groups";
import { extractZipSafely, isSafeZipEntryName } from "./zip-extract";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import yazl from "yazl";

async function buildZip(
  dir: string,
  entries: { name: string; content: Buffer }[],
): Promise<string> {
  const zipPath = join(dir, "test.zip");
  const zip = new yazl.ZipFile();
  for (const e of entries) {
    zip.addBuffer(e.content, e.name);
  }
  zip.end();
  await new Promise<void>((resolve, reject) => {
    zip.outputStream
      .pipe(createWriteStream(zipPath))
      .on("close", () => resolve())
      .on("error", reject);
  });
  return zipPath;
}

describe("validateFileRegistration", () => {
  it("accepts zip extension", () => {
    const r = validateFileRegistration("a.zip", BigInt(1000));
    expect(r.ok).toBe(true);
  });
});

describe("headerOverlapRatio", () => {
  it("suggests similar groups at 80%", () => {
    const a = ["First Name", "Last Name", "Email", "Company"];
    const b = ["First Name", "Last Name", "Email", "Company", "Notes"];
    expect(headerOverlapRatio(a, b)).toBeGreaterThanOrEqual(0.8);
  });
});

describe("extractZipSafely", () => {
  it("rejects path traversal names", () => {
    expect(isSafeZipEntryName("../evil.csv")).toBe(false);
    expect(isSafeZipEntryName("/etc/passwd")).toBe(false);
    expect(isSafeZipEntryName("data/export.csv")).toBe(true);
  });

  it("extracts nested csv members", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pip-zip-"));
    try {
      const zipPath = await buildZip(dir, [
        {
          name: "folder/data.csv",
          content: Buffer.from("name,email\nx,y@test.com"),
        },
      ]);
      const out = join(dir, "out");
      const members = await extractZipSafely(zipPath, out);
      expect(members.length).toBe(1);
      expect(extnameLower(members[0]!.relativePath)).toBe(".csv");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("campaign from sheet name", () => {
  it("applies via sheet row options", async () => {
    const { applySheetRowOptions } = await import(
      "./staging/sheet-row-options"
    );
    const n = applySheetRowOptions(
      {},
      {
        fileName: "event.xlsx",
        sheetName: "GESS Dubai 2026",
        mappingOptions: { campaignMode: "sheet_name" },
      },
    );
    expect(n.campaignName).toBe("GESS Dubai 2026");
  });
});