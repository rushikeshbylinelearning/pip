import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { generateCandidates } from "@/modules/intelligence/candidates";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  first: z.string().min(1),
  last: z.string().min(1),
  domain: z.string().min(1),
  organizationId: z.string().uuid().optional(),
  prospectId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.EMAILS_FIND);
  if (auth.response) return auth.response;

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  if (parsed.data.prospectId) {
    const { findVisibleProspect } = await import("@/modules/prospects/service");
    const visible = await findVisibleProspect(auth.session, parsed.data.prospectId);
    if (!visible) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }

  const candidates = await generateCandidates({
    ...parsed.data,
    session: auth.session,
  });
  return NextResponse.json({ candidates });
}