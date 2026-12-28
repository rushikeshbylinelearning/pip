import type { Prisma } from "@prisma/client";

/** Visible in lists: not soft-deleted and not merged away. */
export const activeProspectWhere: Prisma.ProspectWhereInput = {
  deletedAt: null,
  mergedIntoId: null,
};

export const activeProspectSql = `p."deletedAt" IS NULL AND p."mergedIntoId" IS NULL`;