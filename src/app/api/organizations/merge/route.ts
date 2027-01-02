import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { mergeOrganizations } from "@/modules/organizations/merge";
import { NextResponse } from "next/server";
import { z } from "zod";

const schema = z.object({
  survivorId: z.string().uuid(),
  mergedId: z.string().uuid(),
  fieldChoices: z.record(z.string(), z.enum(["survivor", "merged"])).default({}),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_MERGE);
  if (auth.response) return auth.response;
  const body = schema.safeParse(await request.json());
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const result = await mergeOrganizations(
    auth.session,
    body.data.survivorId,
    body.data.mergedId,
    body.data.fieldChoices,
  );
  if (!result.ok) {
    const status = result.error === "FORBIDDEN" ? 403 : 404;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ ok: true, mergeLogId: result.mergeLogId });
}