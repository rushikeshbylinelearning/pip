import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { saveGeneratedCandidateToProspect } from "@/modules/intelligence/candidates";
import { getProspectById } from "@/modules/prospects/service";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  prospectId: z.string().uuid(),
  email: z.string().min(3),
  pattern: z.string().min(1),
  score: z.number().min(0).max(100),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.EMAILS_FIND);
  if (auth.response) return auth.response;
  const session = auth.session;

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const prospect = await getProspectById(session, parsed.data.prospectId);
  if (!prospect) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const result = await saveGeneratedCandidateToProspect(parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 409 });
  }
  return NextResponse.json({ emailId: result.emailId });
}