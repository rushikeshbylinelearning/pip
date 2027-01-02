import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { applyProspectEmailAction } from "@/modules/intelligence/prospect-email-verify";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  action: z.enum(["confirm", "bounced", "wrong", "primary"]),
});

type Params = { params: Promise<{ emailId: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_VERIFY);
  if (auth.response) return auth.response;
  const session = auth.session;

  const { emailId } = await params;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const result = await applyProspectEmailAction(
    session,
    emailId,
    parsed.data.action,
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.error === "NOT_FOUND" ? 404 : 400 },
    );
  }
  return NextResponse.json({ ok: true });
}