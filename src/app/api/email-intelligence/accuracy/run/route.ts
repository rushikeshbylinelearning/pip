import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { startEvaluateEngineJob } from "@/modules/intelligence/evaluate-engine";
import { NextResponse } from "next/server";

export async function POST() {
  const auth = await withPermission(PERMISSIONS.EMAILS_EVALUATE);
  if (auth.response) return auth.response;
  const jobId = await startEvaluateEngineJob(auth.session.id);
  return NextResponse.json({ jobId });
}
