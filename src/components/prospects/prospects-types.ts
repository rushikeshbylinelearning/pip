import type { ProspectEmailStatus, ProspectStatus } from "@prisma/client";

export type FilterLookups = {
  users: { id: string; name: string }[];
  campaigns: { id: string; name: string }[];
  imports: { id: string; name: string }[];
  customFields?: { key: string; label: string }[];
  canExport?: boolean;
  isAdmin?: boolean;
  permissions?: string[];
};

export type GridFiltersState = {
  q: string;
  status: string;
  emailStatus: string;
  verificationStale: boolean;
  assignedToId: string;
  previouslyAssignedToId: string;
  campaignId: string;
  importId: string;
  noActivityDays: string;
  organizationId: string;
  organizationName: string;
};

export type ProspectRow = {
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
  seniority?: string | null;
  visitType?: string | null;
  isPublisher?: boolean | null;
  isAttendee?: boolean | null;
  orgIndustry?: string | null;
  orgSizeRange?: string | null;
  orgWebsite?: string | null;
  campaignName?: string | null;
  initialChannel?: string | null;
  outreachEmailAccount?: string | null;
  sourceDate?: string | null;
  detail1?: string | null;
  detail2?: string | null;
  linkedinLabel?: string | null;
  city?: string | null;
  country?: string | null;
  customFields?: Record<string, unknown> | null;
  raw?: Record<string, unknown> | null;
};