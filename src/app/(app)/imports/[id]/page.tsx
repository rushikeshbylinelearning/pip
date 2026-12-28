import { ImportWizard, type ImportDto } from "@/components/imports/import-wizard";
import { requireAdmin } from "@/lib/auth";
import { getImportById } from "@/modules/imports/service";
import { computeImportLiveProgress } from "@/modules/imports/live-progress";
import { serializeImport } from "@/modules/imports/serialize";
import { notFound } from "next/navigation";

type Props = { params: Promise<{ id: string }> };

export default async function ImportDetailPage({ params }: Props) {
  await requireAdmin();
  const { id } = await params;
  const imp = await getImportById(id);
  if (!imp) notFound();

  const base = serializeImport(imp) as ImportDto;
  const liveProgress = await computeImportLiveProgress(imp, imp.files);
  const dto: ImportDto = {
    ...base,
    liveProgress,
    progressPercent:
      liveProgress.total > 0 ? liveProgress.percent : base.progressPercent,
  };

  return (
    <div className="space-y-2">
      <h1 className="text-lg font-semibold">{imp.name}</h1>
      <ImportWizard initial={dto} />
    </div>
  );
}