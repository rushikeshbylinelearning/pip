"use server";

import { requireAdmin } from "@/lib/auth";
import {
  isPaidEnrichmentEnabled,
  setPaidEnrichmentEnabled,
} from "@/lib/feature-flags";
import {
  getProspectVisibility,
  setProspectVisibility,
  type ProspectVisibility,
} from "@/modules/settings/service";

export async function readVisibility(): Promise<ProspectVisibility> {
  await requireAdmin();
  return getProspectVisibility();
}

export async function saveVisibility(visibility: ProspectVisibility) {
  await requireAdmin();
  await setProspectVisibility(visibility);
}

export async function readPaidEnrichment(): Promise<boolean> {
  await requireAdmin();
  return isPaidEnrichmentEnabled();
}

export async function savePaidEnrichment(enabled: boolean) {
  await requireAdmin();
  await setPaidEnrichmentEnabled(enabled);
}