import { requireAdminApi } from "@/lib/api-admin";
import { enqueue, ensureQueue, JOB_CHECK_ORG_DOMAINS } from "@/lib/queue";
import { NextResponse } from "next/server";

export async function POST() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  await ensureQueue(JOB_CHECK_ORG_DOMAINS);
  await enqueue(JOB_CHECK_ORG_DOMAINS, {});
  return NextResponse.json({ ok: true, enqueued: true });
}