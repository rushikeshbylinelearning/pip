import type { ImportStagingRowStatus, ProspectStatus } from "@prisma/client";
import type { MappingOptions } from "@/modules/prospects/import";

export type NormalizedProspectRow = {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  email?: string;
  title?: string;
  seniority?: string;
  organization?: string;
  organizationDomain?: string | null;
  organizationIndustry?: string;
  organizationSizeRange?: string;
  organizationWebsite?: string;
  organizationAddress?: string;
  linkedinUrl?: string;
  linkedinLabel?: string;
  schoolName?: string;
  location?: string;
  city?: string;
  address?: string;
  country?: string;
  notes?: string;
  visitType?: string;
  isPublisher?: boolean | null;
  isAttendee?: boolean | null;
  detail1?: string;
  detail2?: string;
  status?: ProspectStatus;
  sourceDate?: string;
  campaignName?: string;
  initialChannel?: string;
  outreachEmailAccount?: string;
  extra?: Record<string, string>;
  customFields?: Record<string, unknown>;
};

export type StagingCheckpoint =
  | { phase: "stage"; fileId: string; sheetName: string; rowNumber: number }
  | { phase: "commit"; lastId: string }
  | { phase: "undo"; lastId: string };

export type ConflictField =
  | "firstName"
  | "lastName"
  | "title"
  | "seniority"
  | "organization"
  | "email"
  | "linkedinUrl"
  | "location"
  | "city"
  | "address"
  | "country"
  | "notes"
  | "schoolName"
  | "visitType"
  | "detail1"
  | "detail2";

export type ConflictRule = "keep_existing" | "use_incoming" | "incoming_if_empty";

export type ImportConflictRules = Partial<Record<ConflictField, ConflictRule>>;

export const DEFAULT_CONFLICT_RULES: ImportConflictRules = {
  firstName: "keep_existing",
  lastName: "keep_existing",
  title: "incoming_if_empty",
  seniority: "incoming_if_empty",
  organization: "incoming_if_empty",
  email: "incoming_if_empty",
  linkedinUrl: "incoming_if_empty",
  location: "incoming_if_empty",
  city: "incoming_if_empty",
  address: "incoming_if_empty",
  country: "incoming_if_empty",
  notes: "incoming_if_empty",
  schoolName: "incoming_if_empty",
  visitType: "incoming_if_empty",
  detail1: "incoming_if_empty",
  detail2: "incoming_if_empty",
};

export type RowConflict = {
  field: ConflictField;
  existing: string;
  incoming: string;
};

export function isTerminalStagingStatus(
  status: ImportStagingRowStatus,
): boolean {
  return (
    status === "SKIPPED" ||
    status === "DUPLICATE_IN_IMPORT" ||
    status === "ERROR"
  );
}

export type BuildRowContext = {
  mappingOptions?: MappingOptions | null;
  customFieldTypes?: Record<string, "TEXT" | "NUMBER" | "BOOLEAN" | "DATE" | "URL">;
};