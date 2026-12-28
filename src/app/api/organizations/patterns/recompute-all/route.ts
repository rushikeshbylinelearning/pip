import { requireAdminApi } from "@/lib/api-admin";
import { startLearnPatternsAllJob } from "@/modules/intelligence/learn-patterns-jobs";
import { NextResponse } from "next/server";

export async function POST() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  const jobId = await startLearnPatternsAllJob();
  return NextResponse.json({ jobId });
}