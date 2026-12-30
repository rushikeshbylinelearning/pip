import {
  MAPPING_EXTRA,
  MAPPING_IGNORE,
  normalizeHeaderLabel,
  type MappingChoice,
} from "@/modules/prospects/import";

export const ORG_IMPORT_TARGET_FIELDS = [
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
  "notes",
] as const;

export type OrgImportTargetField = (typeof ORG_IMPORT_TARGET_FIELDS)[number];

export const ORG_IMPORT_FIELD_LABELS: Record<string, string> = {
  "org.organization": "Organization name",
  "org.domain": "Domain",
  "org.email": "Email (extract domain)",
  "org.website": "Website",
  "org.additionalDomains": "Additional domains",
  "org.industry": "Industry",
  "org.sizeRange": "Company size",
  "org.country": "Country",
  "org.city": "City",
  "org.address": "Address",
  "org.parent": "Parent company name",
  "org.aliases": "Aliases (; separated)",
  "org.type": "Organization type",
  notes: "Notes",
  [MAPPING_EXTRA]: "Keep as extra data (raw)",
  [MAPPING_IGNORE]: "Ignore",
};

export const ORG_HEADER_ALIAS_MAP: Record<string, MappingChoice> = {
  company: "org.organization",
  "company name": "org.organization",
  organization: "org.organization",
  organisation: "org.organization",
  account: "org.organization",
  school: "org.organization",
  institution: "org.organization",
  employer: "org.organization",
  domain: "org.domain",
  "email domain": "org.domain",
  "mail domain": "org.domain",
  email: "org.email",
  mail: "org.email",
  "email id": "org.email",
  "e mail": "org.email",
  "e-mail": "org.email",
  "contact email": "org.email",
  website: "org.website",
  url: "org.website",
  web: "org.website",
  "company link": "org.website",
  "company website": "org.website",
  industry: "org.industry",
  sector: "org.industry",
  "company size": "org.sizeRange",
  employees: "org.sizeRange",
  headcount: "org.sizeRange",
  country: "org.country",
  city: "org.city",
  address: "org.address",
  "parent company": "org.parent",
  parent: "org.parent",
  "other names": "org.aliases",
  aliases: "org.aliases",
  "also known as": "org.aliases",
  type: "org.type",
  notes: "notes",
  "additional domains": "org.additionalDomains",
  domains: "org.additionalDomains",
};

export function autoMapOrgHeaders(
  headers: string[],
  template: Record<string, MappingChoice> | null,
): Record<string, MappingChoice> {
  const mapping: Record<string, MappingChoice> = {};
  for (const header of headers) {
    if (template?.[header]) {
      mapping[header] = template[header]!;
      continue;
    }
    const key = normalizeHeaderLabel(header);
    mapping[header] = ORG_HEADER_ALIAS_MAP[key] ?? MAPPING_EXTRA;
  }
  return mapping;
}

export function validateOrgSheetMapping(
  mapping: Record<string, MappingChoice>,
): { ok: true } | { ok: false; message: string } {
  const targets = new Set(Object.values(mapping));
  const hasIdentity =
    targets.has("org.organization") ||
    targets.has("org.domain") ||
    targets.has("org.email") ||
    targets.has("org.website");
  if (!hasIdentity) {
    return {
      ok: false,
      message:
        "Map at least one of Organization name, Domain, Email, or Website.",
    };
  }
  return { ok: true };
}