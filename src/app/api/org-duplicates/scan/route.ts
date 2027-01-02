import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { enqueue, ensureQueue, JOB_ORG_DEDUP_SCAN } from "@/lib/queue";
import { NextResponse } from "next/server";

export async function POST() {
  const auth = await withPermission(PERMISSIONS.DUPLICATES_SCAN);
  if (auth.response) return auth.response;
  await ensureQueue(JOB_ORG_DEDUP_SCAN);
  await enqueue(JOB_ORG_DEDUP_SCAN, {});
  return NextResponse.json({ ok: true, enqueued: true });
}