import { prisma } from "@/lib/db";

export type DedupWeights = {
  sameLinkedin: number;
  sameEmail: number;
  sameNameSameOrg: number;
  similarNameSameOrg: number;
  sameNameSameDomain: number;
  sameNameSameLocation: number;
  similarOrgSameName: number;
  sameTitleSameName: number;
  differentLinkedinSameOrg: number;
  differentDomainDifferentOrg: number;
  strongThreshold: number;
  possibleThreshold: number;
};

export const DEFAULT_DEDUP_WEIGHTS: DedupWeights = {
  sameLinkedin: 50,
  sameEmail: 35,
  sameNameSameOrg: 30,
  similarNameSameOrg: 20,
  sameNameSameDomain: 20,
  sameNameSameLocation: 15,
  similarOrgSameName: 10,
  sameTitleSameName: 5,
  differentLinkedinSameOrg: -40,
  differentDomainDifferentOrg: -20,
  strongThreshold: 80,
  possibleThreshold: 40,
};

const SETTINGS_KEY = "dedup.weights";

export async function getDedupWeights(): Promise<DedupWeights> {
  const row = await prisma.setting.findUnique({ where: { key: SETTINGS_KEY } });
  if (!row?.value || typeof row.value !== "object") {
    return DEFAULT_DEDUP_WEIGHTS;
  }
  return { ...DEFAULT_DEDUP_WEIGHTS, ...(row.value as DedupWeights) };
}