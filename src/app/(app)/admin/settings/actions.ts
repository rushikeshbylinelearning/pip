"use server";

import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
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
  await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  return getProspectVisibility();
}

export async function saveVisibility(visibility: ProspectVisibility) {
  await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  await setProspectVisibility(visibility);
}

export async function readPaidEnrichment(): Promise<boolean> {
  await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  return isPaidEnrichmentEnabled();
}

export async function savePaidEnrichment(enabled: boolean) {
  await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  await setPaidEnrichmentEnabled(enabled);
}