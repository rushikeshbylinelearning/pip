import { SettingsForm } from "@/components/admin/settings-form";
import { FormPageShell } from "@/components/form-page-shell";
import { readVisibility } from "@/app/(app)/admin/settings/actions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: pageTitle("Settings"),
};

export default async function AdminSettingsPage() {
  const visibility = await readVisibility();
  return (
    <FormPageShell>
      <SettingsForm initialVisibility={visibility} />
    </FormPageShell>
  );
}