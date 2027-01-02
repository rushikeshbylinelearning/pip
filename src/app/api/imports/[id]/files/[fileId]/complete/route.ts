import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { assembleImportFile, syncReceivedChunksFromDisk } from "@/modules/imports/files";
import { processUploadedFile } from "@/modules/imports/post-upload";
import { serializeFile } from "@/modules/imports/serialize";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  allowDuplicate: z.boolean().optional(),
});

type Params = { params: Promise<{ id: string; fileId: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const { id, fileId } = await params;
  const json = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(json);

  await syncReceivedChunksFromDisk(id, fileId);

  try {
    const assembled = await assembleImportFile(id, fileId);
    const post = await processUploadedFile(id, fileId, {
      allowDuplicate: parsed.data?.allowDuplicate,
    });

    const allFiles = await prisma.importFile.findMany({ where: { importId: id } });
    const terminal = new Set(["UPLOADED", "ANALYZED", "ANALYZING", "SCANNING", "EXTRACTING"]);
    const allUploaded = allFiles.every(
      (f) => terminal.has(f.status) || f.extractedFromZip || f.parentFileId,
    );

    return NextResponse.json({
      file: serializeFile(assembled),
      duplicateInBatch: post.duplicateInBatch,
      duplicateWarning: post.duplicateWarning,
      allFilesUploaded: allUploaded,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Complete failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}