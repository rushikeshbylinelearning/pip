import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { startLearnPatternsAllJob } from "@/modules/intelligence/learn-patterns-jobs";
import { NextResponse } from "next/server";

export async function POST() {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_LEARN_PATTERNS);
  if (auth.response) return auth.response;

  const jobId = await startLearnPatternsAllJob(auth.session.id);
  return NextResponse.json({ jobId });
}