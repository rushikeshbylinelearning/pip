import { ImportTypeChooser } from "@/components/imports/import-type-chooser";
import { FormPageShell } from "@/components/form-page-shell";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: pageTitle("New import"),
};

export default async function NewImportPage() {
  await requirePermission(PERMISSIONS.IMPORTS_CREATE);
  return (
    <FormPageShell>
      <ImportTypeChooser />
    </FormPageShell>
  );
}