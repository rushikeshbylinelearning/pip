import { ImportWizard } from "@/components/imports/import-wizard";
import type { ImportDto } from "@/components/imports/import-dto";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { getImportById } from "@/modules/imports/service";
import { computeImportLiveProgress } from "@/modules/imports/live-progress";
import { savedMatchingNameForSignatures } from "@/modules/imports/saved-matching";
import { serializeImport } from "@/modules/imports/serialize";
import { notFound } from "next/navigation";
import { Suspense } from "react";

type Props = { params: Promise<{ id: string }> };

export default async function ImportDetailPage({ params }: Props) {
  await requirePermission(PERMISSIONS.IMPORTS_VIEW);
  const { id } = await params;
  const imp = await getImportById(id);
  if (!imp) notFound();

  const base = serializeImport(imp) as ImportDto;
  const liveProgress = await computeImportLiveProgress(imp, imp.files);
  const savedMatchingName = await savedMatchingNameForSignatures(
    imp.files.flatMap((f) => f.sheets.map((s) => s.headerSignature)),
  );
  const dto: ImportDto = {
    ...base,
    liveProgress,
    savedMatchingName,
    progressPercent:
      liveProgress.total > 0 ? liveProgress.percent : base.progressPercent,
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1200px] flex-col gap-4">
      <h1 className="text-lg font-semibold">{imp.name}</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading import…</p>}>
        <ImportWizard initial={dto} />
      </Suspense>
    </div>
  );
}