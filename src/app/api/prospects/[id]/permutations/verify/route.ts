import { requireUserApi } from "@/lib/api-user";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { verifyEmail } from "@/modules/intelligence/verify";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  emails: z.array(z.string().email()).min(1).max(50),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  await params;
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