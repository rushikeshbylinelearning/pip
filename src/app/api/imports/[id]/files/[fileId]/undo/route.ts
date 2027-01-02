import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getImportById, startUndoFileJob } from "@/modules/imports/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string; fileId: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_UNDO);
  if (auth.response) return auth.response;

  const { id, fileId } = await params;
  const imp = await getImportById(id);
  if (!imp) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (imp.status !== "COMPLETED") {
    return NextResponse.json(
      { error: "Import must be completed to undo a single file" },
      { status: 400 },
    );
  }

  await startUndoFileJob(id, fileId);
  return NextResponse.json({ ok: true });
}