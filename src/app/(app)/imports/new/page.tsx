import { requireAdmin } from "@/lib/auth";
import { createImport } from "@/modules/imports/service";
import { redirect } from "next/navigation";

export default async function NewImportPage() {
  const user = await requireAdmin();
  const imp = await createImport(user.id);
  redirect(`/imports/${imp.id}`);
}