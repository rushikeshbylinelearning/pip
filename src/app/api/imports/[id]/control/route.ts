import { requireAdminApi } from "@/lib/api-admin";
import {
  cancelImport,
  getImportById,
  pauseImport,
  resumeImport,
} from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  action: z.enum(["pause", "resume", "cancel"]),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const { id } = await params;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  if (parsed.data.action === "pause") await pauseImport(id);
  if (parsed.data.action === "resume") await resumeImport(id);
  if (parsed.data.action === "cancel") await cancelImport(id);

  const imp = await getImportById(id);
  return NextResponse.json({ import: imp ? serializeImport(imp) : null });
}