import { isFreeEmailDomain } from "@/lib/free-email-domains";
import {
  extractDomain,
  normalizeEmail,
  normalizeLinkedin,
  normalizeName,
  normalizeOrgName,
} from "@/lib/normalize";
import {
  coerceCustomFieldValue,
  mapImportStatus,
  parseAddressParts,
  parseCompanySizeRange,
  parseImportBoolean,
  parseImportDate,
  parseLinkedInImportValue,
  parseWebsiteToDomain,
} from "@/modules/prospects/import-transforms";
import type { MappingChoice } from "@/modules/prospects/import";
import {
  isCustomMappingChoice,
  MAPPING_EXTRA,
  MAPPING_IGNORE,
} from "@/modules/prospects/import";
import type { ImportStagingRowStatus, ProspectStatus } from "@prisma/client";
import { pickEmailFromRawRecord } from "./email-from-raw";
import type { BuildRowContext, NormalizedProspectRow } from "./types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function stripFormula(value: string): string {
  const v = value.trim();
  if (v.startsWith("=")) return v.replace(/^=+/, "").trim();
  return v;
}

/** Excel / sheet exports sometimes store `{ formula, result }` as JSON text in a cell. */
export function unwrapSpreadsheetCellValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object") {
    const o = value as { result?: unknown; formula?: unknown };
    if (o.result != null && String(o.result).trim()) {
      return stripFormula(String(o.result).trim());
    }
  }
  let s = String(value).trim();
  if (s.startsWith("{") && s.includes('"result"')) {
    try {
      const parsed = JSON.parse(s) as { result?: unknown };
      if (parsed?.result != null && String(parsed.result).trim()) {
        s = String(parsed.result).trim();
      }
    } catch {
      /* not JSON */
    }
  }
  return stripFormula(s);
}

export function displayProspectNamePart(value: string | null | undefined): string {
  return unwrapSpreadsheetCellValue(value ?? "");
}

export function applyMappingToRow(
  headers: string[],
  cells: string[],
  mapping: Record<string, MappingChoice>,
): Record<string, string> {
  const raw: Record<string, string> = {};
  const extra: Record<string, string> = {};

  headers.forEach((header, i) => {
    const choice = mapping[header] ?? MAPPING_EXTRA;
    const value = unwrapSpreadsheetCellValue(cells[i]);
    if (!value) return;
    if (choice === MAPPING_IGNORE) return;
    if (choice === MAPPING_EXTRA) {
      extra[header] = value;
      return;
    }
    if (isCustomMappingChoice(choice)) {
      raw[choice] = value;
      return;
    }
    raw[choice] = value;
  });

  if (Object.keys(extra).length) {
    raw.extra = JSON.stringify(extra);
  }
  return raw;
}

export function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
} {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) {
    return { firstName: parts[0]!, lastName: "" };
  }
  return {
    firstName: parts[0]!,
    lastName: parts.slice(1).join(" "),
  };
}

export function buildNormalizedRow(
  mapped: Record<string, string>,
  ctx: BuildRowContext = {},
): {
  normalized: NormalizedProspectRow;
  normEmail: string | null;
  normLinkedin: string | null;
  normOrgKey: string | null;
  status: ImportStagingRowStatus;
  errors: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const normalized: NormalizedProspectRow = {};
  const customFields: Record<string, unknown> = {};
  const dateOrder = ctx.mappingOptions?.dateOrder ?? "DMY";
  const statusOverrides = (ctx.mappingOptions?.statusOverrides ?? {}) as Record<
    string,
    ProspectStatus
  >;

  let firstName = mapped.firstName ?? "";
  let lastName = mapped.lastName ?? "";
  if ((!firstName || !lastName) && mapped.fullName) {
    const split = splitFullName(mapped.fullName);
    firstName = firstName || split.firstName;
    lastName = lastName || split.lastName;
  }

  if (firstName) normalized.firstName = normalizeName(firstName);
  if (lastName) normalized.lastName = normalizeName(lastName);
  if (mapped.fullName) normalized.fullName = normalizeName(mapped.fullName);
  else if (firstName || lastName) {
    normalized.fullName = normalizeName(`${firstName} ${lastName}`.trim());
  }

  if (mapped.title) normalized.title = mapped.title.trim();
  if (mapped.seniority) normalized.seniority = mapped.seniority.trim();
  if (mapped["org.organization"]) {
    normalized.organization = mapped["org.organization"].trim();
  } else if (mapped.organization) {
    normalized.organization = mapped.organization.trim();
  }
  if (mapped.schoolName) normalized.schoolName = mapped.schoolName.trim();
  if (mapped.location) normalized.location = mapped.location.trim();
  if (mapped.city) normalized.city = mapped.city.trim();
  if (mapped.address) normalized.address = mapped.address.trim();
  if (mapped.country) normalized.country = mapped.country.trim();
  if (mapped.notes) normalized.notes = mapped.notes.trim();
  if (mapped.visitType) normalized.visitType = mapped.visitType.trim();
  if (mapped.detail1) normalized.detail1 = mapped.detail1.trim();
  if (mapped.detail2) normalized.detail2 = mapped.detail2.trim();
  if (mapped.campaignName) normalized.campaignName = mapped.campaignName.trim();
  if (mapped.initialChannel) normalized.initialChannel = mapped.initialChannel.trim();
  if (mapped.outreachEmailAccount) {
    normalized.outreachEmailAccount = mapped.outreachEmailAccount.trim();
  }

  if (mapped["org.industry"]) normalized.organizationIndustry = mapped["org.industry"].trim();
  if (mapped["org.sizeRange"]) {
    const sized = parseCompanySizeRange(mapped["org.sizeRange"]);
    normalized.organizationSizeRange = sized.sizeRange;
    if (sized.sizeMin != null) customFields.company_size_min = sized.sizeMin;
    if (sized.sizeMax != null) customFields.company_size_max = sized.sizeMax;
  }
  if (mapped["org.website"]) {
    const web = parseWebsiteToDomain(mapped["org.website"]);
    normalized.organizationWebsite = web.website;
    if (web.domain) normalized.organizationDomain = web.domain;
  }
  if (mapped["org.address"]) normalized.organizationAddress = mapped["org.address"].trim();
  if (mapped["org.domain"]) {
    const d = mapped["org.domain"].trim().toLowerCase().replace(/^www\./, "");
    if (d && !isFreeEmailDomain(d)) normalized.organizationDomain = d;
  }

  if (mapped.isPublisher) {
    const b = parseImportBoolean(mapped.isPublisher);
    normalized.isPublisher = b.value;
    if (b.warning) warnings.push(b.warning);
  }
  if (mapped.isAttendee) {
    const b = parseImportBoolean(mapped.isAttendee);
    normalized.isAttendee = b.value;
    if (b.warning) warnings.push(b.warning);
  }

  if (mapped.status) {
    const st = mapImportStatus(mapped.status, statusOverrides);
    if (st.status) normalized.status = st.status;
    if (st.rawStatus) {
      customFields.raw_status = st.rawStatus;
    }
    if (st.warning) warnings.push(st.warning);
  }

  if (mapped.sourceDate) {
    const d = parseImportDate(mapped.sourceDate, dateOrder);
    if (d.date) normalized.sourceDate = d.date.toISOString();
    if (d.warning) warnings.push(d.warning);
  }

  if (mapped.linkedinUrl) {
    const li = parseLinkedInImportValue(mapped.linkedinUrl);
    if (li.linkedinUrl) {
      const norm = normalizeLinkedin(li.linkedinUrl) ?? li.linkedinUrl;
      normalized.linkedinUrl = norm;
    }
    if (li.linkedinLabel) normalized.linkedinLabel = li.linkedinLabel;
    if (li.warning) warnings.push(li.warning);
  }

  if (normalized.address) {
    const parts = parseAddressParts(normalized.address, {
      city: normalized.city,
      country: normalized.country,
    });
    if (parts.city && !normalized.city) normalized.city = parts.city;
    if (parts.country && !normalized.country) normalized.country = parts.country;
  }

  for (const [key, value] of Object.entries(mapped)) {
    if (!isCustomMappingChoice(key)) continue;
    const fieldKey = key.slice("custom:".length);
    const type = ctx.customFieldTypes?.[fieldKey] ?? "TEXT";
    customFields[fieldKey] = coerceCustomFieldValue(type, value, dateOrder);
  }

  if (mapped.extra) {
    try {
      normalized.extra = JSON.parse(mapped.extra) as Record<string, string>;
    } catch {
      normalized.extra = { extra: mapped.extra };
    }
  }

  if (Object.keys(customFields).length) {
    normalized.customFields = customFields;
  }

  let normEmail: string | null = null;
  const mappedEmail =
    mapped.email?.trim() ||
    pickEmailFromRawRecord({
      ...(normalized.extra ?? {}),
      ...Object.fromEntries(
        Object.entries(mapped).filter(([k]) => k !== "extra"),
      ),
    });

  if (mappedEmail) {
    const email = normalizeEmail(mappedEmail);
    if (!EMAIL_RE.test(email)) {
      errors.push("Invalid email format; email dropped");
    } else {
      normEmail = email;
      normalized.email = email;
      const domain = extractDomain(email);
      if (domain && !isFreeEmailDomain(domain)) {
        if (!normalized.organizationDomain) normalized.organizationDomain = domain;
        if (!normalized.organization) normalized.organization = domain;
      }
    }
  }

  if (
    normalized.organizationWebsite &&
    !normalized.organizationDomain
  ) {
    const web = parseWebsiteToDomain(normalized.organizationWebsite);
    if (web.domain) normalized.organizationDomain = web.domain;
  }

  let normLinkedin: string | null = null;
  if (normalized.linkedinUrl) {
    const li = normalizeLinkedin(normalized.linkedinUrl);
    if (li) {
      normLinkedin = li;
      normalized.linkedinUrl = li;
    }
  }

  let normOrgKey: string | null = null;
  if (normalized.organizationDomain) {
    normOrgKey = normalized.organizationDomain;
  } else if (normalized.organization) {
    normOrgKey = normalizeOrgName(normalized.organization);
  }

  const hasName =
    Boolean(normalized.fullName) ||
    (Boolean(normalized.firstName) && Boolean(normalized.lastName));
  const hasEmail = Boolean(normEmail);
  let status: ImportStagingRowStatus = "VALID";
  if (!hasName && !hasEmail) {
    status = "SKIPPED";
    errors.push("Missing name and email");
  }

  for (const w of warnings) {
    errors.push(`Warning: ${w}`);
  }

  return { normalized, normEmail, normLinkedin, normOrgKey, status, errors };
}

export function mergeNormalized(
  winner: NormalizedProspectRow,
  duplicate: NormalizedProspectRow,
): NormalizedProspectRow {
  const out = { ...winner };
  const keys = Object.keys(duplicate) as (keyof NormalizedProspectRow)[];
  for (const key of keys) {
    const v = duplicate[key];
    if (v === undefined || v === null || v === "") continue;
    if (key === "extra" && typeof v === "object") {
      out.extra = { ...(out.extra ?? {}), ...(v as Record<string, string>) };
    } else if (key === "customFields" && typeof v === "object") {
      out.customFields = { ...(out.customFields ?? {}), ...(v as object) };
    } else if (!out[key]) {
      (out as Record<string, unknown>)[key] = v;
    }
  }
  return out;
}