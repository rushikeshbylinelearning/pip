import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { createImport, listImports } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import { NextResponse } from "next/server";
import { z } from "zod";

const createSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  type: z.enum(["PROSPECTS", "ORGANIZATIONS", "BOUNCES"]).optional(),
});

const listQuerySchema = z.object({
  type: z.enum(["PROSPECTS", "ORGANIZATIONS", "BOUNCES"]).optional(),
});

export async function GET(request: Request) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_VIEW);
  if (auth.response) return auth.response;

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = listQuerySchema.safeParse(params);
  const imports = await listImports(parsed.success ? parsed.data.type : undefined);
  return NextResponse.json({
    imports: imports.map((i) => serializeImport(i)),
  });
}

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const json = await request.json().catch(() => ({}));
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const imp = await createImport(
    auth.session.id,
    parsed.data.name,
    parsed.data.type ?? "PROSPECTS",
  );
  return NextResponse.json({ import: serializeImport(imp) }, { status: 201 });
}