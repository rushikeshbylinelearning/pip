import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { CHUNK_SIZE_BYTES } from "@/lib/storage";
import { markChunkReceived } from "@/modules/imports/files";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 300;

type Params = {
  params: Promise<{ id: string; fileId: string; n: string }>;
};

export async function PUT(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const { id, fileId, n } = await params;
  const chunkIndex = parseInt(n, 10);
  if (Number.isNaN(chunkIndex) || chunkIndex < 0) {
    return NextResponse.json({ error: "Invalid chunk index" }, { status: 400 });
  }

  const buffer = Buffer.from(await request.arrayBuffer());
  if (buffer.length === 0 || buffer.length > CHUNK_SIZE_BYTES) {
    return NextResponse.json({ error: "Invalid chunk size" }, { status: 400 });
  }

  try {
    const file = await markChunkReceived(id, fileId, chunkIndex, buffer);
    return NextResponse.json({
      receivedChunks: file.receivedChunks,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}