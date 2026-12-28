import type { ProspectEmailStatus, ProspectStatus } from "@prisma/client";

export type SortModelItem = { colId: string; sort: "asc" | "desc" };

export type FilterModelValue = {
  filterType?: string;
  type?: string;
  filter?: string | number;
};

export type ProspectGridFilter = {
  sortModel?: SortModelItem[];
  filterModel?: Record<string, FilterModelValue>;
  q?: string;
  status?: ProspectStatus;
  organizationId?: string;
  includeOrgSubsidiaries?: boolean;
  assignedToId?: string;
  previouslyAssignedToId?: string;
  emailStatus?: ProspectEmailStatus;
  verificationStale?: boolean;
  campaignId?: string;
  importId?: string;
  noActivityDays?: number;
  seniority?: string;
  visitType?: string;
  industry?: string;
};

export type ProspectGridQueryInput = ProspectGridFilter & {
  startRow: number;
  endRow: number;
  sortModel: SortModelItem[];
  filterModel: Record<string, FilterModelValue>;
};

export type ProspectGridRow = {
  id: string;
  version: number;
  firstName: string;
  lastName: string;
  title: string | null;
  notes: string | null;
  organizationId: string | null;
  organizationName: string | null;
  email: string | null;
  emailStatus: ProspectEmailStatus | null;
  linkedinUrl: string | null;
  location: string | null;
  status: ProspectStatus;
  assignedToId: string | null;
  assignedToName: string | null;
  lastActivityAt: string | null;
  updatedAt: string;
  seniority: string | null;
  visitType: string | null;
  isPublisher: boolean | null;
  isAttendee: boolean | null;
  orgIndustry: string | null;
  orgSizeRange: string | null;
  orgWebsite: string | null;
  orgGroupName?: string | null;
  orgDomains?: string | null;
  campaignName: string | null;
  initialChannel: string | null;
  outreachEmailAccount: string | null;
  sourceDate: string | null;
  detail1: string | null;
  detail2: string | null;
  linkedinLabel: string | null;
  city: string | null;
  country: string | null;
  customFields: Record<string, unknown> | null;
  raw: Record<string, unknown> | null;
};

export type ProspectPatchChanges = {
  firstName?: string;
  lastName?: string;
  title?: string | null;
  location?: string | null;
  status?: ProspectStatus;
  notes?: string | null;
  organizationId?: string | null;
  newOrganizationName?: string | null;
  assignedToId?: string | null;
};

export type BulkProspectAction =
  | "assign"
  | "set_status"
  | "add_campaign"
  | "soft_delete"
  | "cell_updates";

export type BulkCellUpdate = {
  id: string;
  version: number;
  field: string;
  value: unknown;
};

export type ProspectGridResult = {
  rows: ProspectGridRow[];
  lastRow: number;
};