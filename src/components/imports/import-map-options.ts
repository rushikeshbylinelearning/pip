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

export type MappingOptionGroup = {
  label: string;
  options: { value: MappingChoice; label: string }[];
};

export function buildOrgOnlyMappingOptionGroups(): MappingOptionGroup[] {
  return [
    {
      label: "Organization",
      options: ORG_IMPORT_TARGET_FIELDS.map((f) => ({
        value: f as MappingChoice,
        label: ORG_IMPORT_FIELD_LABELS[f] ?? f,
      })),
    },
    {
      label: "Other",
      options: [
        { value: MAPPING_EXTRA, label: ORG_IMPORT_FIELD_LABELS[MAPPING_EXTRA] },
        { value: MAPPING_IGNORE, label: ORG_IMPORT_FIELD_LABELS[MAPPING_IGNORE] },
      ],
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
      label: "Prospect",
      options: PROSPECT_TARGET_FIELDS.map((f) => ({
        value: f,
        label: MAPPING_FIELD_LABELS[f] ?? f,
      })),
    },
    {
      label: "Organization",
      options: ORG_TARGET_FIELDS.map((f) => ({
        value: f,
        label: MAPPING_FIELD_LABELS[f] ?? f,
      })),
    },
    {
      label: "Outreach",
      options: OUTREACH_TARGET_FIELDS.map((f) => ({
        value: f,
        label: MAPPING_FIELD_LABELS[f] ?? f,
      })),
    },
    {
      label: "Custom",
      options: [
        ...customFields.map((c) => ({
          value: `custom:${c.key}` as MappingChoice,
          label: c.label,
        })),
        { value: "__create_custom__" as MappingChoice, label: "+ Create custom field…" },
      ],
    },
    {
      label: "Other",
      options: [
        { value: MAPPING_EXTRA, label: MAPPING_FIELD_LABELS[MAPPING_EXTRA] },
        { value: MAPPING_IGNORE, label: MAPPING_FIELD_LABELS[MAPPING_IGNORE] },
      ],
    },
  ];
}