import { requireUserApi } from "@/lib/api-user";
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
  const auth = await requireUserApi();
  if (auth.response) return auth.response;

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const candidates = await generateCandidates(parsed.data);
  return NextResponse.json({ candidates });
}