import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { mergeProspects } from "@/modules/prospects/merge";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  survivorId: z.string().uuid(),
  mergedIds: z.array(z.string().uuid()).min(1).max(5),
  fieldChoices: z.record(z.string(), z.enum(["survivor", "merged"])).default({}),
  versions: z.record(z.string(), z.number().int().min(1)),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_MERGE);
  if (auth.response) return auth.response;

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const result = await mergeProspects(auth.session, parsed.data);
  if (!result.ok) {
    const status =
      result.error === "VERSION_CONFLICT"
        ? 409
        : result.error === "FORBIDDEN"
          ? 403
          : 404;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json(result);
}