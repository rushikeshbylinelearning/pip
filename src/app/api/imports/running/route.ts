import { requireAdminApi } from "@/lib/api-admin";
import { computeImportLiveProgress } from "@/modules/imports/live-progress";
import { getRunningImport } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const imp = await getRunningImport();
  if (!imp) {
    return NextResponse.json({ import: null });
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