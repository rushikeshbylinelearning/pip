import { isFreeEmailDomain } from "@/lib/free-email-domains";
import { normalizeLinkedin } from "@/lib/normalize";
import type { ProspectStatus } from "@prisma/client";

export type DateOrder = "DMY" | "MDY";

const LINKEDIN_URL_RE = /linkedin\.com\/in\//i;
const GENERIC_URL_RE = /^https?:\/\//i;

export function parseImportBoolean(value: string): {
  value: boolean | null;
  warning?: string;
} {
  const v = value.trim().toLowerCase();
  if (!v) return { value: null };
  if (["yes", "y", "true", "1", "✓", "x"].includes(v)) return { value: true };
  if (["no", "n", "false", "0"].includes(v)) return { value: false };
  return {
    value: null,
    warning: `Could not parse boolean "${value}"`,
  };
}

export function parseLinkedInImportValue(raw: string): {
  linkedinUrl?: string;
  linkedinLabel?: string;
  warning?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (LINKEDIN_URL_RE.test(trimmed)) {
    const normalized = normalizeLinkedin(trimmed);
    if (normalized) return { linkedinUrl: normalized };
    return { linkedinUrl: trimmed };
  }
  if (
    trimmed.includes("| LinkedIn") ||
    !GENERIC_URL_RE.test(trimmed) ||
    !trimmed.includes("linkedin.com")
  ) {
    return {
      linkedinLabel: trimmed,
      warning: "LinkedIn value is a page title, not a URL",
    };
  }
  const normalized = normalizeLinkedin(trimmed);
  if (normalized) return { linkedinUrl: normalized };
  return {
    linkedinLabel: trimmed,
    warning: "LinkedIn value is a page title, not a URL",
  };
}

export function parseWebsiteToDomain(website: string): {
  website: string;
  domain: string | null;
} {
  let url = website.trim();
  if (!url) return { website: "", domain: null };
  if (!GENERIC_URL_RE.test(url)) url = `https://${url}`;
  let hostname: string | null = null;
  try {
    hostname = new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return { website: url, domain: null };
  }
  if (!hostname || hostname === "linkedin.com" || isFreeEmailDomain(hostname)) {
    return { website: url, domain: null };
  }
  return { website: url, domain: hostname };
}

const STATUS_MAP: Record<string, ProspectStatus> = {
  new: "NEW",
  "in progress": "IN_PROGRESS",
  in_progress: "IN_PROGRESS",
  contacted: "CONTACTED",
  replied: "REPLIED",
  "not interested": "NOT_INTERESTED",
  not_interested: "NOT_INTERESTED",
  dnc: "DO_NOT_CONTACT",
  "do not contact": "DO_NOT_CONTACT",
  do_not_contact: "DO_NOT_CONTACT",
};

export function mapImportStatus(
  raw: string,
  overrides: Record<string, ProspectStatus> = {},
): {
  status?: ProspectStatus;
  rawStatus?: string;
  warning?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const key = trimmed.toLowerCase().replace(/\s+/g, " ");
  if (overrides[trimmed] || overrides[key]) {
    return { status: overrides[trimmed] ?? overrides[key] };
  }
  const mapped = STATUS_MAP[key] ?? STATUS_MAP[key.replace(/\s/g, "_")];
  if (mapped) return { status: mapped };
  return {
    rawStatus: trimmed,
    warning: `Unknown status "${trimmed}" — kept default; stored as raw_status`,
  };
}

export function excelSerialToDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial < 1) return null;
  const utcDays = Math.floor(serial - 25569);
  const ms = utcDays * 86400 * 1000;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseImportDate(
  raw: string,
  order: DateOrder = "DMY",
): { date: Date | null; warning?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { date: null };
  const asNum = Number(trimmed);
  if (!Number.isNaN(asNum) && trimmed.match(/^\d+(\.\d+)?$/)) {
    const fromExcel = excelSerialToDate(asNum);
    if (fromExcel) return { date: fromExcel };
  }
  const iso = Date.parse(trimmed);
  if (!Number.isNaN(iso) && trimmed.includes("-") && trimmed.length >= 10) {
    return { date: new Date(iso) };
  }
  const dmy = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const a = parseInt(dmy[1]!, 10);
    const b = parseInt(dmy[2]!, 10);
    let y = parseInt(dmy[3]!, 10);
    if (y < 100) y += 2000;
    const day = order === "DMY" ? a : b;
    const month = order === "DMY" ? b : a;
    const d = new Date(Date.UTC(y, month - 1, day));
    if (d.getUTCFullYear() === y && d.getUTCMonth() === month - 1 && d.getUTCDate() === day) {
      return { date: d };
    }
  }
  const mon = trimmed.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/);
  if (mon) {
    const parsed = Date.parse(`${mon[2]} ${mon[1]}, ${mon[3]}`);
    if (!Number.isNaN(parsed)) return { date: new Date(parsed) };
  }
  return { date: null, warning: `Could not parse date "${raw}"` };
}

export function parseCompanySizeRange(raw: string): {
  sizeRange: string;
  sizeMin?: number;
  sizeMax?: number;
} {
  const text = raw.trim();
  if (!text) return { sizeRange: "" };
  const norm = text.toLowerCase().replace(/\s/g, "");
  const rangeK = norm.match(/^(\d+(?:\.\d+)?)k-(\d+(?:\.\d+)?)k$/);
  if (rangeK) {
    const min = Math.round(parseFloat(rangeK[1]!) * 1000);
    const max = Math.round(parseFloat(rangeK[2]!) * 1000);
    return { sizeRange: text, sizeMin: min, sizeMax: max };
  }
  const rangePlain = norm.match(/^(\d+)-(\d+)$/);
  if (rangePlain) {
    const min = parseInt(rangePlain[1]!, 10);
    const max = parseInt(rangePlain[2]!, 10);
    return { sizeRange: text, sizeMin: min, sizeMax: max };
  }
  const single = norm.match(/^(\d+)$/);
  if (single) {
    const n = parseInt(single[1]!, 10);
    return { sizeRange: text, sizeMin: n, sizeMax: n };
  }
  return { sizeRange: text };
}

const COUNTRY_ALIASES: Record<string, string> = {
  uae: "United Arab Emirates",
  "united arab emirates": "United Arab Emirates",
  "saudi arabia": "Saudi Arabia",
  ksa: "Saudi Arabia",
  india: "India",
  qatar: "Qatar",
  oman: "Oman",
  kuwait: "Kuwait",
  bahrain: "Bahrain",
  egypt: "Egypt",
  uk: "United Kingdom",
  "united kingdom": "United Kingdom",
  usa: "United States",
  us: "United States",
  "united states": "United States",
};

export function parseAddressParts(
  address: string,
  existing: { city?: string; country?: string },
): { city?: string; country?: string } {
  const parts = address
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return {};
  const out: { city?: string; country?: string } = {};
  const last = parts[parts.length - 1]!.toLowerCase();
  const country = COUNTRY_ALIASES[last];
  if (country && !existing.country) out.country = country;
  if (parts.length >= 2 && !existing.city) {
    const cityPart = parts[parts.length - (country ? 2 : 1)]!;
    if (cityPart && cityPart.length < 80) out.city = cityPart;
  }
  return out;
}

export function channelToActivityType(channel: string): "EMAIL_SENT" | "CALL" | "MEETING" | "NOTE" {
  const c = channel.trim().toLowerCase();
  if (c.includes("email")) return "EMAIL_SENT";
  if (c.includes("call") || c.includes("phone")) return "CALL";
  if (c.includes("meeting")) return "MEETING";
  if (c.includes("linkedin")) return "NOTE";
  return "NOTE";
}

export function coerceCustomFieldValue(
  type: "TEXT" | "NUMBER" | "BOOLEAN" | "DATE" | "URL",
  raw: string,
  dateOrder: DateOrder = "DMY",
): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  switch (type) {
    case "TEXT":
      return trimmed;
    case "NUMBER": {
      const n = Number(trimmed.replace(/,/g, ""));
      return Number.isNaN(n) ? trimmed : n;
    }
    case "BOOLEAN":
      return parseImportBoolean(trimmed).value;
    case "DATE":
      return parseImportDate(trimmed, dateOrder).date?.toISOString() ?? trimmed;
    case "URL":
      return trimmed;
    default:
      return trimmed;
  }
}

export function labelToCustomKey(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 64);
}