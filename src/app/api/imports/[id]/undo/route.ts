import { requireAdminApi } from "@/lib/api-admin";
import { getImportById, startUndoJob } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  confirmName: z.string().min(1),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  if (auth.session.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }

  const { id } = await params;
  const imp = await getImportById(id);
  if (!imp) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success || parsed.data.confirmName !== imp.name) {
    return NextResponse.json(
      { error: "Type the import name exactly to confirm undo" },
      { status: 400 },
    );
  }

  await startUndoJob(id);
  const updated = await getImportById(id);
  return NextResponse.json({ import: updated ? serializeImport(updated) : null });
}