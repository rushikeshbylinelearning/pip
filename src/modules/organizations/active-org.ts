import type { Prisma } from "@prisma/client";

export const activeOrganizationWhere: Prisma.OrganizationWhereInput = {
  mergedIntoId: null,
};