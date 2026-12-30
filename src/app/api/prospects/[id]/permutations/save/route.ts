import { requireUserApi } from "@/lib/api-user";
import { normalizeEmail } from "@/lib/normalize";
import { promoteCandidateByEmail } from "@/modules/intelligence/candidate-actions";
import { normalizeStoredPattern } from "@/modules/intelligence/email-pattern-library";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  emails: z.array(
    z.object({
      email: z.string().email(),
      patternKey: z.string(),
      label: z.string().optional(),
    }),
  ),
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

  const created: string[] = [];
  for (const row of parsed.data.emails) {
    const email = normalizeEmail(row.email);
    const promoted = await promoteCandidateByEmail({
      prospectId: id,
      email,
      pattern: normalizeStoredPattern(row.patternKey),
      score: row.label === "Most likely" ? 85 : 50,
      provenance: "PATTERN_INFERRED",
    });
    if (promoted.ok) created.push(email);
  }

  return NextResponse.json({ saved: created.length, emails: created });
}