import { ImportTypeChooser } from "@/components/imports/import-type-chooser";
import { FormPageShell } from "@/components/form-page-shell";
import { requireAdmin } from "@/lib/auth";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: pageTitle("New import"),
};

export default async function NewImportPage() {
  await requireAdmin();
  return (
    <FormPageShell>
      <ImportTypeChooser />
    </FormPageShell>
  );
}