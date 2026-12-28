import { createHash } from "node:crypto";
import { normalizeHeaderLabel } from "./import";

export function buildHeaderSignature(headers: string[]): string {
  const normalized = headers.map(normalizeHeaderLabel).filter(Boolean).sort();
  return createHash("sha256").update(normalized.join("|")).digest("hex");
}