import { countProspectsLinkableByImport } from "./link-prospects";

export async function getOrgImportReviewMeta(importId: string) {
  const linkableProspects = await countProspectsLinkableByImport(importId);
  return { linkableProspects };
}