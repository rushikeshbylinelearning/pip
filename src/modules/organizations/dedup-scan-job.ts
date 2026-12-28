import { scanAllOrgDuplicates } from "@/modules/organizations/dedup";

export async function runOrgDedupScan(): Promise<{ pairsTouched: number }> {
  const pairsTouched = await scanAllOrgDuplicates();
  return { pairsTouched };
}