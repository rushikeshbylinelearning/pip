import {
  ProspectEmailStatus,
  ProspectStatus,
} from "@prisma/client";
import type { ProspectGridFilter, SortModelItem } from "./grid-types";

export function parseJsonParam<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function parseProspectGridFilterFromSearchParams(
  params: URLSearchParams,
): ProspectGridFilter & {
  sortModel: SortModelItem[];
  filterModel: Record<string, { filter?: string }>;
} {
  const status = params.get("status");
  const emailStatus = params.get("emailStatus");
  const noActivityDays = params.get("noActivityDays");
  return {
    q: params.get("q")?.trim() || undefined,
    status: status
      ? (status as ProspectStatus)
      : undefined,
    organizationId: params.get("organizationId") ?? undefined,
    includeOrgSubsidiaries: params.get("includeOrgSubsidiaries") === "true",
    assignedToId: params.get("assignedToId") ?? undefined,
    previouslyAssignedToId: params.get("previouslyAssignedToId") ?? undefined,
    emailStatus: emailStatus
      ? (emailStatus as ProspectEmailStatus)
      : undefined,
    verificationStale: params.get("verificationStale") === "true",
    campaignId: params.get("campaignId") ?? undefined,
    importId: params.get("importId") ?? undefined,
    noActivityDays: noActivityDays
      ? Number(noActivityDays)
      : undefined,
    sortModel: parseJsonParam(params.get("sortModel"), []),
    filterModel: parseJsonParam(params.get("filterModel"), {}),
  };
}