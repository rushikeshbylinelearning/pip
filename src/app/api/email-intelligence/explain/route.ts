import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { explainCandidates } from "@/modules/intelligence/ai/explain";
import { NextResponse } from "next/server";
import { z } from "zod";

const cand = z.object({
  email: z.string(),
  pattern: z.string(),
  plausibility: z.number(),
  whyText: z.string(),
});

const bodySchema = z.object({
  first: z.string(),
  last: z.string(),
  domain: z.string(),
  organizationName: z.string().nullable().optional(),
  top: cand,
  second: cand.optional(),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.EMAILS_FIND);
  if (auth.response) return auth.response;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const result = await explainCandidates(parsed.data);
  return NextResponse.json(result);
}
