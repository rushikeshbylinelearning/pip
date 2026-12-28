import { requireAdminApi } from "@/lib/api-admin";
import { createImport, listImports } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";
import { z } from "zod";

const createSchema = z.object({
  name: z.string().min(1).max(200).optional(),
});

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const imports = await listImports();
  return NextResponse.json({
    imports: imports.map((i) => serializeImport(i)),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const json = await request.json().catch(() => ({}));
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const imp = await createImport(auth.session.id, parsed.data.name);
  return NextResponse.json({ import: serializeImport(imp) }, { status: 201 });
}