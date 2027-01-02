import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { requireWorkerOnline } from "@/lib/worker-guard";
import { getImportById, startCommitJob } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const bodySchema = z.object({
  defaultAssignedToId: z.string().uuid().nullable().optional(),
  defaultCampaignId: z.string().uuid().nullable().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const worker = await requireWorkerOnline();
  if (!worker.ok) return worker.response;

  const { id } = await params;
  const json = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(json);

  if (parsed.success) {
    await prisma.import.update({
      where: { id },
      data: {
        defaultAssignedToId: parsed.data.defaultAssignedToId ?? undefined,
        defaultCampaignId: parsed.data.defaultCampaignId ?? undefined,
      },
    });
  }

  try {
    await startCommitJob(id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Commit failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const imp = await getImportById(id);
  return NextResponse.json({ import: imp ? serializeImport(imp) : null });
}