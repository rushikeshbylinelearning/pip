import {
  ORG_IMPORT_FIELD_LABELS,
  ORG_IMPORT_TARGET_FIELDS,
} from "@/modules/imports/org-import/mapping";
import {
  MAPPING_EXTRA,
  MAPPING_FIELD_LABELS,
  MAPPING_IGNORE,
  ORG_TARGET_FIELDS,
  OUTREACH_TARGET_FIELDS,
  PROSPECT_TARGET_FIELDS,
  type MappingChoice,
} from "@/modules/prospects/import";

export type CustomFieldOption = {
  key: string;
  label: string;
};

export type MappingOption = {
  value: MappingChoice;
  label: string;
  description: string;
};

export type MappingOptionGroup = {
  label: string;
  options: MappingOption[];
};

const FIELD_DESCRIPTIONS: Record<string, string> = {
  firstName: "The person's first name",
  lastName: "The person's last name",
  fullName: "The person's full name",
  title: "Job title",
  seniority: "Level such as manager or director",
  email: "The person's email address",
  linkedinUrl: "LinkedIn profile link",
  location: "City, region, or country as written",
  city: "City",
  country: "Country",
  address: "Street address",
  schoolName: "School or university",
  notes: "Free-text notes",
  visitType: "How they visited or took part",
  isPublisher: "Whether they are a publisher",
  isAttendee: "Whether they are an attendee",
  detail1: "Extra detail from the file",
  detail2: "Another extra detail from the file",
  status: "Where they are in outreach",
  sourceDate: "A date from the file",
  "org.organization": "Company or organization name",
  "org.domain": "Company website domain",
  "org.email": "Company email, used to find the domain",
  "org.website": "Company website",
  "org.additionalDomains": "Other domains for the same company",
  "org.industry": "Industry",
  "org.sizeRange": "Company size",
  "org.country": "Company country",
  "org.city": "Company city",
  "org.address": "Company address",
  "org.parent": "Parent company",
  "org.aliases": "Other names for the company",
  "org.type": "Organization type",
  campaignName: "Campaign this row belongs to",
  initialChannel: "How outreach started",
  outreachEmailAccount: "The mailbox used to send outreach",
  [MAPPING_EXTRA]: "Keep the original value on the prospect",
  [MAPPING_IGNORE]: "Leave this column out of the import",
};

export function fieldLabel(choice: string, customFields: CustomFieldOption[] = []) {
  if (choice === MAPPING_EXTRA) return "Keep as extra information";
  if (choice === MAPPING_IGNORE) return "Don't import";
  if (choice.startsWith("custom:")) {
    const key = choice.slice("custom:".length);
    return customFields.find((f) => f.key === key)?.label ?? key;
  }
  return MAPPING_FIELD_LABELS[choice] ?? ORG_IMPORT_FIELD_LABELS[choice] ?? choice;
}

export function fieldDescription(choice: string) {
  if (choice.startsWith("custom:")) return "A custom field in this workspace";
  return FIELD_DESCRIPTIONS[choice] ?? "Save this column here";
}

export function buildOrgOnlyMappingOptionGroups(): MappingOptionGroup[] {
  return [
    {
      label: "Company",
      options: ORG_IMPORT_TARGET_FIELDS.map((f) => ({
        value: f as MappingChoice,
        label: ORG_IMPORT_FIELD_LABELS[f] ?? f,
        description: fieldDescription(f),
      })),
    },
  ];
}

export function buildMappingOptionGroups(
  customFields: CustomFieldOption[] = [],
  importType: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES" = "PROSPECTS",
): MappingOptionGroup[] {
  if (importType === "ORGANIZATIONS") {
    return buildOrgOnlyMappingOptionGroups();
  }
  return [
    {
      label: "Person",
      options: PROSPECT_TARGET_FIELDS.map((f) => ({
        value: f,
        label: MAPPING_FIELD_LABELS[f] ?? f,
        description: fieldDescription(f),
      })),
    },
    {
      label: "Company",
      options: ORG_TARGET_FIELDS.map((f) => ({
        value: f,
        label: MAPPING_FIELD_LABELS[f] ?? f,
        description: fieldDescription(f),
      })),
    },
    {
      label: "Outreach",
      options: OUTREACH_TARGET_FIELDS.map((f) => ({
        value: f,
        label: MAPPING_FIELD_LABELS[f] ?? f,
        description: fieldDescription(f),
      })),
    },
    {
      label: "Custom fields",
      options: customFields.map((c) => ({
        value: `custom:${c.key}` as MappingChoice,
        label: c.label,
        description: "A custom field in this workspace",
      })),
    },
  ];
}

export const CREATE_FIELD_VALUE = "__create_custom__";
