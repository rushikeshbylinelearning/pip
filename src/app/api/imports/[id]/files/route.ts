import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { CHUNK_SIZE_BYTES } from "@/lib/storage";
import {
  assertBatchFileLimits,
  getImportById,
  importCanAcceptFiles,
} from "@/modules/imports/service";
import { registerImportFile } from "@/modules/imports/files";
import { serializeFile } from "@/modules/imports/serialize";
import { clientResumeKey } from "@/modules/imports/batch-limits";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  originalName: z.string().min(1),
  sizeBytes: z.coerce.bigint(),
  lastModifiedMs: z.coerce.bigint().optional(),
  clientResumeKey: z.string().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const { id } = await params;
  const imp = await getImportById(id);
  if (!imp) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!importCanAcceptFiles(imp.status)) {
    return NextResponse.json(
      { error: "Cannot add files after validation has started" },
      { status: 400 },
    );
  }

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const totalChunks = Math.max(
    1,
    Math.ceil(Number(parsed.data.sizeBytes) / CHUNK_SIZE_BYTES),
  );

  const { prisma } = await import("@/lib/db");
  const resumeKey =
    parsed.data.clientResumeKey ??
    clientResumeKey({
      name: parsed.data.originalName,
      size: Number(parsed.data.sizeBytes),
      lastModified: Number(parsed.data.lastModifiedMs ?? 0),
    });

  const existing = await prisma.importFile.findFirst({
    where: {
      importId: id,
      OR: [{ clientResumeKey: resumeKey }, {
        originalName: parsed.data.originalName,
        sizeBytes: parsed.data.sizeBytes,
        status: "UPLOADING",
      }],
    },
  });
  if (existing) {
    return NextResponse.json({
      file: {
        ...serializeFile(existing),
        chunkSize: CHUNK_SIZE_BYTES,
        resumed: true,
      },
    });
  }

  try {
    await assertBatchFileLimits(id, parsed.data.sizeBytes);
    const file = await registerImportFile({
      importId: id,
      originalName: parsed.data.originalName,
      sizeBytes: parsed.data.sizeBytes,
      totalChunks,
      lastModifiedMs: parsed.data.lastModifiedMs,
      clientResumeKey: resumeKey,
    });

    if (!imp.name.includes(parsed.data.originalName) && imp.files.length === 0) {
      const { prisma } = await import("@/lib/db");
      await prisma.import.update({
        where: { id },
        data: {
          name: `${imp.name} — ${parsed.data.originalName}`,
        },
      });
    }

    return NextResponse.json({
      file: {
        ...serializeFile(file),
        chunkSize: CHUNK_SIZE_BYTES,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Rejected";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}