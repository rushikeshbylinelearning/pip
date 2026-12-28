"use server";

import { requireAdmin } from "@/lib/auth";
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