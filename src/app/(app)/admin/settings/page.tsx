import { SettingsForm } from "@/components/admin/settings-form";
import { FormPageShell } from "@/components/form-page-shell";
import { readPaidEnrichment, readVisibility } from "@/app/(app)/admin/settings/actions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: pageTitle("Settings"),
};

export default async function AdminSettingsPage() {
  const [visibility, paidEnrichment] = await Promise.all([
    readVisibility(),
    readPaidEnrichment(),
  ]);
  return (
    <FormPageShell>
      <SettingsForm initialVisibility={visibility} initialPaidEnrichment={paidEnrichment} />
    </FormPageShell>
  );
}