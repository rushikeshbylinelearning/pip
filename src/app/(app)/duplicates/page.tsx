import { requireUser } from "@/lib/auth";
import { DuplicatesPanel } from "@/components/duplicates/duplicates-panel";

export default async function DuplicatesPage() {
  await requireUser();
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <DuplicatesPanel />
    </div>
  );
}