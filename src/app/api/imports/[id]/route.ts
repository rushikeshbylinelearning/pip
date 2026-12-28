import { requireAdminApi } from "@/lib/api-admin";
import { getImportById } from "@/modules/imports/service";
import { computeImportLiveProgress } from "@/modules/imports/live-progress";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const { id } = await params;
  const imp = await getImportById(id);
  if (!imp) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const base = serializeImport(imp);
  const liveProgress = await computeImportLiveProgress(imp, imp.files);
  return NextResponse.json({
    import: {
      ...base,
      liveProgress,
      progressPercent: liveProgress.total > 0 ? liveProgress.percent : base.progressPercent,
    },
  });
}