import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { normalizeEmail } from "@/lib/normalize";
import { normalizeStoredPattern } from "@/modules/intelligence/email-pattern-library";
import { learnPatternsForOrgDebounced } from "@/modules/intelligence/learn-debounce";
import { findVisibleProspect } from "@/modules/prospects/service";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  email: z.string().email(),
  patternKey: z.string().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_FIND);
  if (auth.response) return auth.response;
  const { id: prospectId } = await params;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const visible = await findVisibleProspect(auth.session, prospectId);
  if (!visible) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const prospect = await prisma.prospect.findFirst({
    where: { id: prospectId, deletedAt: null },
    select: { organizationId: true },
  });
  if (!prospect) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const email = normalizeEmail(parsed.data.email);
  const template = parsed.data.patternKey
    ? normalizeStoredPattern(parsed.data.patternKey)
    : null;

  const patternRow =
    template && prospect.organizationId
      ? await prisma.emailPattern.findFirst({
          where: {
            organizationId: prospect.organizationId,
            pattern: template,
          },
        })
      : null;

  await prisma.emailCandidate.upsert({
    where: {
      prospectId_normalizedEmail: { prospectId, normalizedEmail: email },
    },
    create: {
      prospectId,
      organizationId: prospect.organizationId,
      email: parsed.data.email,
      normalizedEmail: email,
      generationMethod: "PATTERN",
      scores: {},
      plausibility: 0,
      label: "LOW",
      whyText: "Rejected from enrich permutations",
      evidenceRefs: [],
      status: "REJECTED",
      patternId: patternRow?.id ?? null,
    },
    update: { status: "REJECTED" },
  });

  if (patternRow && prospect.organizationId) {
    await prisma.patternEvidence.create({
      data: {
        patternId: patternRow.id,
        prospectId,
        prospectEmailId: null,
        localPart: email.split("@")[0] ?? "",
        weight: 0.25,
        observedAt: new Date(),
        source: "IMPORTED",
        isNegative: true,
      },
    });
    await learnPatternsForOrgDebounced(prospect.organizationId, "IMPORT");
  }

  return NextResponse.json({ ok: true });
}