/**
 * Column mapping targets for imports.
 */
export const PROSPECT_TARGET_FIELDS = [
  "firstName",
  "lastName",
  "fullName",
  "title",
  "seniority",
  "email",
  "linkedinUrl",
  "location",
  "city",
  "country",
  "address",
  "schoolName",
  "notes",
  "visitType",
  "isPublisher",
  "isAttendee",
  "detail1",
  "detail2",
  "status",
  "sourceDate",
] as const;

export const ORG_TARGET_FIELDS = [
  "org.organization",
  "org.domain",
  "org.email",
  "org.website",
  "org.additionalDomains",
  "org.industry",
  "org.sizeRange",
  "org.country",
  "org.city",
  "org.address",
  "org.parent",
  "org.aliases",
  "org.type",
] as const;

export const OUTREACH_TARGET_FIELDS = [
  "campaignName",
  "initialChannel",
  "outreachEmailAccount",
] as const;

/** @deprecated use PROSPECT_TARGET_FIELDS — kept for backwards-compatible imports. */
export const IMPORT_TARGET_FIELDS = [
  ...PROSPECT_TARGET_FIELDS.filter(
    (f) =>
      ![
        "seniority",
        "city",
        "address",
        "visitType",
        "isPublisher",
        "isAttendee",
        "detail1",
        "detail2",
        "status",
        "sourceDate",
      ].includes(f),
  ),
] as const;

export type ProspectTargetField = (typeof PROSPECT_TARGET_FIELDS)[number];
export type OrgTargetField = (typeof ORG_TARGET_FIELDS)[number];
export type OutreachTargetField = (typeof OUTREACH_TARGET_FIELDS)[number];

export const MAPPING_EXTRA = "__extra__" as const;
export const MAPPING_IGNORE = "__ignore__" as const;
export const MAPPING_CUSTOM_PREFIX = "custom:" as const;
export const ORG_MAPPING_PREFIX = "org." as const;

export type ImportTargetField = ProspectTargetField | OrgTargetField | OutreachTargetField;

export type MappingChoice =
  | ImportTargetField
  | `${typeof MAPPING_CUSTOM_PREFIX}${string}`
  | typeof MAPPING_EXTRA
  | typeof MAPPING_IGNORE;

export type SheetCampaignMode =
  | "none"
  | "fixed"
  | "sheet_name"
  | "file_name"
  | "column";

export type MappingOptions = {
  dateOrder?: "DMY" | "MDY";
  statusOverrides?: Record<string, string>;
  campaignMode?: SheetCampaignMode;
  campaignId?: string | null;
  campaignFixedName?: string | null;
  sourceDescription?: string | null;
  sourceCategory?: string | null;
  assignedToId?: string | null;
};

export const MAPPING_FIELD_LABELS: Record<string, string> = {
  firstName: "First name",
  lastName: "Last name",
  fullName: "Full name",
  title: "Title",
  seniority: "Seniority / Level",
  email: "Email",
  linkedinUrl: "LinkedIn URL",
  location: "Location",
  city: "City",
  country: "Country",
  address: "Address",
  schoolName: "School",
  notes: "Notes",
  visitType: "Visit type",
  isPublisher: "Is publisher",
  isAttendee: "Is attendee",
  detail1: "Detail 1",
  detail2: "Detail 2",
  status: "Status",
  sourceDate: "Source date",
  "org.organization": "Organization name",
  "org.domain": "Domain",
  "org.email": "Email (extract domain)",
  "org.website": "Website",
  "org.additionalDomains": "Additional domains",
  "org.industry": "Industry",
  "org.sizeRange": "Company size",
  "org.country": "Country",
  "org.city": "City",
  "org.address": "Organization address",
  "org.parent": "Parent company name",
  "org.aliases": "Aliases",
  "org.type": "Organization type",
  campaignName: "Campaign name",
  initialChannel: "Initial channel",
  outreachEmailAccount: "Email account used",
  [MAPPING_EXTRA]: "Keep as extra data (raw)",
  [MAPPING_IGNORE]: "Ignore",
};

export const HEADER_ALIAS_MAP: Record<string, MappingChoice> = {
  email: "email",
  "e mail": "email",
  "email address": "email",
  "email id": "email",
  "work email": "email",
  "business email": "email",
  "contact email": "email",
  mail: "email",
  "first name": "firstName",
  firstname: "firstName",
  first: "firstName",
  "given name": "firstName",
  fname: "firstName",
  "last name": "lastName",
  lastname: "lastName",
  last: "lastName",
  surname: "lastName",
  lname: "lastName",
  "family name": "lastName",
  "full name": "fullName",
  fullname: "fullName",
  name: "fullName",
  contact: "fullName",
  attendee: "fullName",
  company: "org.organization",
  "company name": "org.organization",
  organisation: "org.organization",
  organization: "org.organization",
  org: "org.organization",
  employer: "org.organization",
  account: "org.organization",
  "account name": "org.organization",
  title: "title",
  "job title": "title",
  position: "title",
  role: "title",
  designation: "title",
  level: "seniority",
  seniority: "seniority",
  "seniority level": "seniority",
  linkedin: "linkedinUrl",
  "linkedin url": "linkedinUrl",
  "linkedin profile": "linkedinUrl",
  "profile url": "linkedinUrl",
  "profile link": "linkedinUrl",
  "linkedin link": "linkedinUrl",
  "person linkedin url": "linkedinUrl",
  school: "schoolName",
  university: "schoolName",
  college: "schoolName",
  institution: "schoolName",
  city: "city",
  location: "location",
  region: "location",
  state: "location",
  country: "country",
  nation: "country",
  address: "address",
  "company address": "org.address",
  notes: "notes",
  comment: "notes",
  comments: "notes",
  "company industry": "org.industry",
  industry: "org.industry",
  sector: "org.industry",
  "company size": "org.sizeRange",
  employees: "org.sizeRange",
  "employee count": "org.sizeRange",
  headcount: "org.sizeRange",
  "company link": "org.website",
  "company website": "org.website",
  website: "org.website",
  "company url": "org.website",
  "nature of visit": "visitType",
  "visitor type": "visitType",
  "visit type": "visitType",
  "participant type": "visitType",
  "publishers yes no": "isPublisher",
  publisher: "isPublisher",
  "attendees yes no": "isAttendee",
  "attendee yes no": "isAttendee",
  "detail 1": "detail1",
  "detail 2": "detail2",
  "initial channel of outreach": "initialChannel",
  channel: "initialChannel",
  "outreach channel": "initialChannel",
  "email account": "outreachEmailAccount",
  "sender account": "outreachEmailAccount",
  "outreach account": "outreachEmailAccount",
  status: "status",
  "lead status": "status",
  "campaign name": "campaignName",
  campaign: "campaignName",
  event: "campaignName",
  date: "sourceDate",
  "event date": "sourceDate",
  "contact date": "sourceDate",
};

export type ImportRow = {
  firstName: string;
  lastName: string;
  email?: string;
  organizationName?: string;
  sourceFile: string;
  sourceSheet: string;
  sourceRow: number;
  raw?: Record<string, unknown>;
};

export function normalizeHeaderLabel(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function mappingTargetForHeader(
  header: string,
): MappingChoice | undefined {
  const key = normalizeHeaderLabel(header);
  return key ? HEADER_ALIAS_MAP[key] : undefined;
}

/** @deprecated use mappingTargetForHeader */
function aliasForHeader(header: string): MappingChoice | undefined {
  return mappingTargetForHeader(header);
}

/**
 * Excel sheets often repeat header labels (e.g. two "Email" columns). Mapping is
 * keyed by header name, so duplicates would overwrite each other and lose the email target.
 */
export function uniqueSheetHeaders(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((header, index) => {
    const trimmed = header.trim();
    const base = trimmed || `Column ${index + 1}`;
    const key = normalizeHeaderLabel(base) || `__col_${index}`;
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 1) return base;
    return `${base} (${count})`;
  });
}

const PERSONAL_LOCATION_KEYS = new Set(["location", "city", "country"]);

function resolveAddressTarget(headers: string[]): "address" | "org.address" {
  for (const h of headers) {
    const a = aliasForHeader(h);
    if (a && PERSONAL_LOCATION_KEYS.has(a as string)) return "org.address";
    const k = normalizeHeaderLabel(h);
    if (PERSONAL_LOCATION_KEYS.has(k)) return "org.address";
  }
  return "address";
}

export function scoreHeaderRow(cells: string[]): number {
  let score = 0;
  for (const cell of cells) {
    if (aliasForHeader(cell)) score += 1;
  }
  return score;
}

export function detectHeaderRowIndex(rows: string[][]): number {
  let bestIndex = 0;
  let bestScore = -1;
  const limit = Math.min(rows.length, 20);
  for (let i = 0; i < limit; i++) {
    const score = scoreHeaderRow(rows[i] ?? []);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  return bestIndex;
}

export function autoMapHeaders(
  headers: string[],
  templateMapping?: Record<string, MappingChoice> | null,
): Record<string, MappingChoice> {
  if (templateMapping) {
    const out: Record<string, MappingChoice> = {};
    for (const header of headers) {
      out[header] =
        templateMapping[header] ??
        templateMapping[normalizeHeaderLabel(header)] ??
        MAPPING_EXTRA;
    }
    return out;
  }

  const addressTarget = resolveAddressTarget(headers);
  const mapping: Record<string, MappingChoice> = {};
  const usedTargets = new Set<string>();

  for (const header of headers) {
    let target = aliasForHeader(header);
    const key = normalizeHeaderLabel(header);
    if (key === "address" || key === "company address") {
      target = addressTarget === "org.address" ? "org.address" : "address";
    } else if (target === "address") {
      target = addressTarget;
    }
    if (target && !usedTargets.has(target)) {
      mapping[header] = target;
      usedTargets.add(target);
    } else {
      mapping[header] = MAPPING_EXTRA;
    }
  }

  return mapping;
}

export type MappingValidationResult =
  | { ok: true }
  | { ok: false; message: string };

export function validateSheetMapping(
  mapping: Record<string, MappingChoice>,
): MappingValidationResult {
  const targets = new Set(Object.values(mapping));
  const hasFullName = targets.has("fullName");
  const hasFirstLast = targets.has("firstName") && targets.has("lastName");
  const hasIdentity = hasFullName || hasFirstLast;
  const hasContact =
    targets.has("email") ||
    targets.has("linkedinUrl") ||
    targets.has("org.organization");

  if (!hasIdentity) {
    return {
      ok: false,
      message:
        "Map full name, or both first and last name, so each row identifies a person.",
    };
  }
  if (!hasContact) {
    return {
      ok: false,
      message:
        "Map at least one of email, LinkedIn URL, or organization so rows can be matched.",
    };
  }
  return { ok: true };
}

export function isCustomMappingChoice(choice: string): choice is `custom:${string}` {
  return choice.startsWith(MAPPING_CUSTOM_PREFIX);
}

export function isOrgMappingChoice(choice: string): boolean {
  return choice.startsWith(ORG_MAPPING_PREFIX) || choice === "org.organization";
}

export async function importProspectRows(
  rows: ImportRow[],
): Promise<{ imported: number; skipped: number }> {
  void rows;
  return { imported: 0, skipped: 0 };
}