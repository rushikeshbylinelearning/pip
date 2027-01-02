import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getProspectById } from "@/modules/prospects/service";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_FIND);
  if (auth.response) return auth.response;
  const { id } = await params;
  const prospect = await getProspectById(auth.session, id);
  if (!prospect) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const rows = await prisma.emailCandidate.findMany({
    where: { prospectId: id, status: { not: "REJECTED" } },
    orderBy: { plausibility: "desc" },
    include: { pattern: { select: { pattern: true, matchCount: true, sampleSize: true, status: true } } },
  });

  const takenEmails = rows
    .filter((r) => r.whyText.startsWith("Taken by "))
    .map((r) => r.normalizedEmail);
  const owners = takenEmails.length
    ? await prisma.prospectEmail.findMany({
        where: {
          normalizedEmail: { in: takenEmails },
          prospect: { deletedAt: null },
        },
        select: { normalizedEmail: true, prospectId: true },
      })
    : [];
  const { prospectIsVisible } = await import("@/modules/prospects/service");
  const visibleOwner = new Map<string, boolean>();
  for (const owner of owners) {
    if (owner.prospectId === id) continue;
    visibleOwner.set(
      owner.normalizedEmail,
      await prospectIsVisible(auth.session, owner.prospectId),
    );
  }

  return NextResponse.json({
    candidates: rows.map((r) => {
      const scores = (r.scores ?? {}) as {
        patternStrength?: number;
        evidenceQuality?: number;
        domainConfidence?: number;
      };
      const takenHidden =
        r.whyText.startsWith("Taken by ") && visibleOwner.get(r.normalizedEmail) !== true;
      const whyText = takenHidden
        ? r.whyText.replace(/^Taken by [^.]*\./, "Taken by another prospect.")
        : r.whyText;
      return {
        id: r.id,
        email: r.email,
        pattern: r.pattern?.pattern ?? "first.last",
        score: r.plausibility,
        plausibility: r.plausibility,
        label: r.label,
        scores: r.scores,
        why: whyText,
        whyText,
        evidenceRefs: r.evidenceRefs,
        status: r.status,
        generationMethod: r.generationMethod,
        aiNote: r.aiNote,
        aiInfluenced: r.aiInfluenced,
        breakdown: {
          patternScore: scores.patternStrength ?? 0,
          evidenceScore: scores.evidenceQuality ?? 0,
          domainScore: scores.domainConfidence ?? 0,
        },
        patternConfidence: r.pattern
          ? {
              matchCount: r.pattern.matchCount,
              sampleSize: r.pattern.sampleSize,
              status: r.pattern.status,
            }
          : null,
      };
    }),
  });
}
