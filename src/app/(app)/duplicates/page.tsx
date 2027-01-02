import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { DuplicatesPanel } from "@/components/duplicates/duplicates-panel";

export default async function DuplicatesPage() {
  await requirePermission(PERMISSIONS.DUPLICATES_VIEW);
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <DuplicatesPanel />
    </div>
  );
}