import type { Prospect, ProspectStatus } from "@prisma/client";

export type ProspectRecord = Prospect;

export type ListProspectsInput = {
  page: number;
  pageSize: number;
  status?: ProspectStatus;
};