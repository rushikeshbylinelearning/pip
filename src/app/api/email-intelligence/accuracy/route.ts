import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { hitRate } from "@/modules/intelligence/evaluate-engine";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.EMAILS_EVALUATE);
  if (auth.response) return auth.response;
  const runs = await prisma.engineEvaluationRun.findMany({
    orderBy: { startedAt: "desc" },
    take: 20,
  });
  const latest = runs[0] ?? null;
  return NextResponse.json({
    latest: latest
      ? {
          ...latest,
          aiComparison: latest.aiComparison,
          startedAt: latest.startedAt.toISOString(),
          finishedAt: latest.finishedAt?.toISOString() ?? null,
          top1Rate: latest.sampleSize ? latest.top1Hits / latest.sampleSize : 0,
          top3Rate: latest.sampleSize ? latest.top3Hits / latest.sampleSize : 0,
          likelyTop1: hitRate(
            (latest.byLabel as Record<string, { n: number; top1: number; top3: number }>)
              ?.LIKELY ?? { n: 0, top1: 0, top3: 0 },
            "top1",
          ),
        }
      : null,
    history: runs.map((r) => ({
      id: r.id,
      startedAt: r.startedAt.toISOString(),
      sampleSize: r.sampleSize,
      top1Hits: r.top1Hits,
      top3Hits: r.top3Hits,
      missed: r.missed,
      suggestedThresholds: r.suggestedThresholds,
    })),
  });
}
