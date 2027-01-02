import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { normalizeEmail } from "@/lib/normalize";
import { promoteCandidateByEmail } from "@/modules/intelligence/candidate-actions";
import { normalizeStoredPattern } from "@/modules/intelligence/email-pattern-library";
import { getProspectPermutationBundle } from "@/modules/intelligence/prospect-permutations-service";
import { findVisibleProspect } from "@/modules/prospects/service";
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
  const auth = await withPermission(PERMISSIONS.EMAILS_FIND);
  if (auth.response) return auth.response;
  const { id } = await params;
  const visible = await findVisibleProspect(auth.session, id);
  if (!visible) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const bundle = await getProspectPermutationBundle(id, undefined, undefined, auth.session);
  const scoreByEmail = new Map(
    (bundle?.permutations ?? []).map((p) => [normalizeEmail(p.email), p.score ?? 0]),
  );

  const created: string[] = [];
  for (const row of parsed.data.emails) {
    const email = normalizeEmail(row.email);
    const promoted = await promoteCandidateByEmail({
      prospectId: id,
      email,
      pattern: normalizeStoredPattern(row.patternKey),
      score: scoreByEmail.get(email) ?? 0,
      provenance: "PATTERN_INFERRED",
    });
    if (promoted.ok) created.push(email);
  }

  return NextResponse.json({ saved: created.length, emails: created });
}