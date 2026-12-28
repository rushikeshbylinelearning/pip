import { requireAdminApi } from "@/lib/api-admin";
import { prisma } from "@/lib/db";
import { saveScoringSettings } from "@/modules/intelligence/scoring-settings";
import { startEvaluateEngineJob } from "@/modules/intelligence/evaluate-engine";
import { NextResponse } from "next/server";

export async function POST() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const latest = await prisma.engineEvaluationRun.findFirst({
    orderBy: { startedAt: "desc" },
  });
  const suggested = latest?.suggestedThresholds as { likelyThreshold?: number } | null;
  if (!suggested?.likelyThreshold) {
    return NextResponse.json({ error: "No suggestion" }, { status: 400 });
  }
  await saveScoringSettings({ likelyThreshold: suggested.likelyThreshold });
  const jobId = await startEvaluateEngineJob(auth.session.id);
  return NextResponse.json({ ok: true, likelyThreshold: suggested.likelyThreshold, jobId });
}
