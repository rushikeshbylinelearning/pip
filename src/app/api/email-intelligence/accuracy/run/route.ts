import { requireAdminApi } from "@/lib/api-admin";
import { startEvaluateEngineJob } from "@/modules/intelligence/evaluate-engine";
import { NextResponse } from "next/server";

export async function POST() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const jobId = await startEvaluateEngineJob(auth.session.id);
  return NextResponse.json({ jobId });
}
