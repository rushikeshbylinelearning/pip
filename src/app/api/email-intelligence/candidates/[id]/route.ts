import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  promoteCandidate,
  rejectCandidate,
  selectCandidate,
} from "@/modules/intelligence/candidate-actions";
import { runVerifyOnProspectEmail } from "@/modules/intelligence/prospect-email-verify";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  action: z.enum(["select", "reject", "promote", "verify"]),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_FIND);
  if (auth.response) return auth.response;
  const { id } = await params;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (parsed.data.action === "reject") {
    const r = await rejectCandidate(id, auth.session);
    if (!r.ok) {
      const status = r.error === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: r.error }, { status });
    }
    return NextResponse.json({ ok: true });
  }
  if (parsed.data.action === "select") {
    const s = await selectCandidate(id, auth.session);
    if (!s.ok) {
      const status = s.error === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: s.error }, { status });
    }
    const r = await promoteCandidate(id, undefined, auth.session);
    if (!r.ok) {
      const status = r.error === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: r.error }, { status });
    }
    return NextResponse.json({ ok: true, emailId: r.emailId });
  }
  const r = await promoteCandidate(id, undefined, auth.session);
  if (!r.ok) {
    const status = r.error === "NOT_FOUND" ? 404 : 400;
    return NextResponse.json({ error: r.error }, { status });
  }
  if (parsed.data.action === "verify") {
    const v = await runVerifyOnProspectEmail(auth.session, r.emailId, {
      trigger: "user",
    });
    if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
    return NextResponse.json({ ok: true, emailId: r.emailId, verification: v });
  }
  return NextResponse.json({ ok: true, emailId: r.emailId });
}
