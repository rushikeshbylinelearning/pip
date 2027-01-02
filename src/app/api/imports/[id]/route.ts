import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getImportById } from "@/modules/imports/service";
import { computeImportLiveProgress } from "@/modules/imports/live-progress";
import { savedMatchingNameForSignatures } from "@/modules/imports/saved-matching";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_VIEW);
  if (auth.response) return auth.response;

  const { id } = await params;
  const imp = await getImportById(id);
  if (!imp) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const base = serializeImport(imp);
  const liveProgress = await computeImportLiveProgress(imp, imp.files);
  const savedMatchingName = await savedMatchingNameForSignatures(
    imp.files.flatMap((f) => f.sheets.map((s) => s.headerSignature)),
  );
  return NextResponse.json({
    import: {
      ...base,
      liveProgress,
      savedMatchingName,
      progressPercent: liveProgress.total > 0 ? liveProgress.percent : base.progressPercent,
    },
  });
}