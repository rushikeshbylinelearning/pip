import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { requireWorkerOnline } from "@/lib/worker-guard";
import { getImportById, startValidateJob } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { buildHeaderSignature } from "@/modules/prospects/import-signature";

const bodySchema = z.object({
  saveTemplate: z.boolean().optional(),
  templateName: z.string().min(1).max(120).optional(),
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

  try {
  if (parsed.success && parsed.data.saveTemplate && parsed.data.templateName) {
    const imp = await getImportById(id);
    if (imp) {
      for (const file of imp.files) {
        for (const sheet of file.sheets) {
          if (!sheet.included || !sheet.mapping) continue;
          const headers = sheet.headers as string[];
          const signature = buildHeaderSignature(headers);
          await prisma.mappingTemplate.upsert({
            where: { headerSignature: signature },
            create: {
              name: parsed.data.templateName,
              headerSignature: signature,
              mapping: sheet.mapping,
              mappingOptions: sheet.mappingOptions ?? undefined,
              createdById: auth.session.id,
            },
            update: {
              name: parsed.data.templateName,
              mapping: sheet.mapping,
              mappingOptions: sheet.mappingOptions ?? undefined,
            },
          });
          break;
        }
      }
    }
  }

    await startValidateJob(id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Validation failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const imp = await getImportById(id);
  return NextResponse.json({ import: imp ? serializeImport(imp) : null });
}