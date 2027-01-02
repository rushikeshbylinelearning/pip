import { SettingsForm } from "@/components/admin/settings-form";
import { FormPageShell } from "@/components/form-page-shell";
import { readPaidEnrichment, readVisibility } from "@/app/(app)/admin/settings/actions";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: pageTitle("Settings"),
};

export default async function AdminSettingsPage() {
  await requirePermission(PERMISSIONS.SETTINGS_MANAGE);
  const [visibility, paidEnrichment] = await Promise.all([
    readVisibility(),
    readPaidEnrichment(),
  ]);
  return (
    <FormPageShell className="max-w-[1280px]">
      <SettingsForm initialVisibility={visibility} initialPaidEnrichment={paidEnrichment} />
    </FormPageShell>
  );
}
