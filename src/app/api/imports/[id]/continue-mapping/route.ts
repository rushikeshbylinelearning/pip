import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { requireWorkerOnline } from "@/lib/worker-guard";
import { getImportById, startMappingPhase } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const worker = await requireWorkerOnline();
  if (!worker.ok) return worker.response;

  const { id } = await params;
  try {
    await startMappingPhase(id);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not continue to mapping";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const imp = await getImportById(id);
  return NextResponse.json({ import: imp ? serializeImport(imp) : null });
}