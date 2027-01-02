import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { verifyEmail } from "@/modules/intelligence/verify";
import { findVisibleProspect } from "@/modules/prospects/service";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  emails: z.array(z.string().email()).min(1).max(50),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_VERIFY);
  if (auth.response) return auth.response;
  const { id } = await params;
  const visible = await findVisibleProspect(auth.session, id);
  if (!visible) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (await isPaidEnrichmentEnabled()) {
    return NextResponse.json(
      { error: "Use paid verification from prospect email row" },
      { status: 400 },
    );
  }

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const results = await Promise.all(
    parsed.data.emails.map(async (email) => {
      const v = await verifyEmail(email);
      return {
        email,
        status: v.status,
        subChecks: v.subChecks,
        stages: v.stages,
      };
    }),
  );

  return NextResponse.json({ results });
}