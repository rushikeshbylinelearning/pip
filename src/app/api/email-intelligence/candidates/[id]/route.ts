import { requireUserApi } from "@/lib/api-user";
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
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const { id } = await params;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (parsed.data.action === "reject") {
    const r = await rejectCandidate(id);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  if (parsed.data.action === "select") {
    const s = await selectCandidate(id);
    if (!s.ok) return NextResponse.json({ error: s.error }, { status: 400 });
    const r = await promoteCandidate(id);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, emailId: r.emailId });
  }
  const r = await promoteCandidate(id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  if (parsed.data.action === "verify") {
    const v = await runVerifyOnProspectEmail(auth.session, r.emailId, {
      trigger: "user",
    });
    if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
    return NextResponse.json({ ok: true, emailId: r.emailId, verification: v });
  }
  return NextResponse.json({ ok: true, emailId: r.emailId });
}
