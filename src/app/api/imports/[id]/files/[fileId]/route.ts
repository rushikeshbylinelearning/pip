import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  removeImportFile,
  syncReceivedChunksFromDisk,
} from "@/modules/imports/files";
import { prisma } from "@/lib/db";
import { serializeFile } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string; fileId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_VIEW);
  if (auth.response) return auth.response;

  const { id, fileId } = await params;
  await syncReceivedChunksFromDisk(id, fileId);

  const file = await prisma.importFile.findFirst({
    where: { id: fileId, importId: id },
  });
  if (!file) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ file: serializeFile(file) });
}

export async function DELETE(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const { id, fileId } = await params;
  await removeImportFile(id, fileId);
  return NextResponse.json({ ok: true });
}