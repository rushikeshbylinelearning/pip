import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { enqueue, JOB_DEDUP_SCAN } from "@/lib/queue";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  organizationId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.DUPLICATES_SCAN);
  if (auth.response) return auth.response;

  const json = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const job = await prisma.backgroundJob.create({
    data: {
      type: JOB_DEDUP_SCAN,
      status: "PENDING",
      payload: { ...parsed.data, userId: auth.session.id },
    },
  });

  await enqueue(JOB_DEDUP_SCAN, { backgroundJobId: job.id, ...parsed.data });

  return NextResponse.json({ jobId: job.id });
}