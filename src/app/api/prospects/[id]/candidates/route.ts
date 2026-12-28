import { requireUserApi } from "@/lib/api-user";
import { getProspectById } from "@/modules/prospects/service";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const { id } = await params;
  const prospect = await getProspectById(auth.session, id);
  if (!prospect) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const rows = await prisma.emailCandidate.findMany({
    where: { prospectId: id, status: { not: "REJECTED" } },
    orderBy: { plausibility: "desc" },
    include: { pattern: { select: { pattern: true, matchCount: true, sampleSize: true, status: true } } },
  });
  return NextResponse.json({
    candidates: rows.map((r) => {
      const scores = (r.scores ?? {}) as {
        patternStrength?: number;
        evidenceQuality?: number;
        domainConfidence?: number;
      };
      return {
        id: r.id,
        email: r.email,
        pattern: r.pattern?.pattern ?? "first.last",
        score: r.plausibility,
        plausibility: r.plausibility,
        label: r.label,
        scores: r.scores,
        why: r.whyText,
        whyText: r.whyText,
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
