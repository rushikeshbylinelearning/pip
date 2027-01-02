import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { labelToCustomKey } from "@/modules/prospects/import-transforms";
import { NextResponse } from "next/server";
import { z } from "zod";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.CUSTOM_FIELDS_MANAGE);
  if (auth.response) return auth.response;
  const fields = await prisma.customFieldDef.findMany({
    orderBy: { label: "asc" },
  });
  return NextResponse.json({ fields });
}

const createSchema = z.object({
  label: z.string().min(1).max(120),
  key: z.string().min(1).max(64).optional(),
  type: z.enum(["TEXT", "NUMBER", "BOOLEAN", "DATE", "URL"]),
  entity: z.enum(["PROSPECT", "ORGANIZATION"]).optional(),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.CUSTOM_FIELDS_MANAGE);
  if (auth.response) return auth.response;
  const json = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const key = parsed.data.key ?? labelToCustomKey(parsed.data.label);
  try {
    const field = await prisma.customFieldDef.create({
      data: {
        key,
        label: parsed.data.label,
        type: parsed.data.type,
        entity: parsed.data.entity ?? "PROSPECT",
        createdById: auth.session.id,
      },
    });
    return NextResponse.json({ field });
  } catch {
    return NextResponse.json({ error: "Key already exists" }, { status: 409 });
  }
}