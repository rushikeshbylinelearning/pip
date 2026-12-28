import { extnameLower } from "./files";

export type DetectedFileKind =
  | "csv"
  | "xlsx"
  | "xls"
  | "zip"
  | "unknown";

const SIG_ZIP = [0x50, 0x4b, 0x03, 0x04];
const SIG_XLSX = [0x50, 0x4b, 0x03, 0x04];
const SIG_XLS = [0xd0, 0xcf, 0x11, 0xe0];

function startsWith(buf: Buffer, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  return sig.every((b, i) => buf[i] === b);
}

export function detectFileKindFromBuffer(
  buf: Buffer,
  fileName: string,
): DetectedFileKind {
  const ext = extnameLower(fileName);
  if (startsWith(buf, SIG_ZIP)) {
    if (ext === ".zip" || ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
      if (ext === ".zip") return "zip";
      if (ext === ".xlsx") return "xlsx";
      if (ext === ".xls") return "xls";
    }
    return ext === ".zip" ? "zip" : "xlsx";
  }
  if (startsWith(buf, SIG_XLS)) return "xls";
  if (ext === ".csv") return "csv";
  return "unknown";
}

export function assertExtensionMatchesMagic(
  fileName: string,
  kind: DetectedFileKind,
): void {
  const ext = extnameLower(fileName);
  if (kind === "zip" && ext !== ".zip") {
    throw new Error("File content is a ZIP archive but extension is not .zip");
  }
  if (kind === "xlsx" && ext !== ".xlsx") {
    throw new Error("File content looks like xlsx but extension does not match");
  }
  if (kind === "xls" && ext !== ".xls") {
    throw new Error("File content looks like xls but extension does not match");
  }
  if (kind === "unknown" && ![".csv"].includes(ext)) {
    throw new Error("Unrecognized file type (magic bytes)");
  }
}