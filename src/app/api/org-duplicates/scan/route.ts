import { requireAdminApi } from "@/lib/api-admin";
import { enqueue, ensureQueue, JOB_ORG_DEDUP_SCAN } from "@/lib/queue";
import { NextResponse } from "next/server";

export async function POST() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  await ensureQueue(JOB_ORG_DEDUP_SCAN);
  await enqueue(JOB_ORG_DEDUP_SCAN, {});
  return NextResponse.json({ ok: true, enqueued: true });
}