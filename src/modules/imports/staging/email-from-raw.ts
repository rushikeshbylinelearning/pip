import { normalizeEmail } from "@/lib/normalize";
import { mappingTargetForHeader } from "@/modules/prospects/import";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function pickEmailFromRawRecord(
  raw: Record<string, unknown> | null | undefined,
): string | null {
  if (!raw) return null;
  for (const [key, value] of Object.entries(raw)) {
    if (key === "extra" || value == null) continue;
    if (mappingTargetForHeader(key) !== "email") continue;
    const email = normalizeEmail(String(value).trim());
    if (EMAIL_RE.test(email)) return email;
  }
  return null;
}