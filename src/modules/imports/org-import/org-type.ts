import type { OrganizationType } from "@prisma/client";

export function parseOrgType(raw: string | undefined): OrganizationType {
  if (!raw?.trim()) return "COMPANY";
  const v = raw.trim().toLowerCase();
  if (v.includes("school")) return "SCHOOL";
  if (v.includes("univers")) return "UNIVERSITY";
  if (v.includes("gov")) return "GOVERNMENT";
  if (v.includes("nonprofit") || v.includes("charity")) return "NONPROFIT";
  if (v.includes("group") || v.includes("holding")) return "GROUP";
  return "COMPANY";
}