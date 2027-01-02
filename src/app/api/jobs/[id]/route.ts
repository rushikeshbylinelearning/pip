import { withAuth } from "@/lib/with-permission";
import { prisma } from "@/lib/db";
import {
  canViewJob,
  resolveJobOwnerId,
  serializeJobForClient,
} from "@/lib/job-access";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withAuth();
  if (auth.response) return auth.response;

  const { id } = await params;
  const job = await prisma.backgroundJob.findUnique({ where: { id } });
  if (!job) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ownerId = await resolveJobOwnerId(job);
  if (!canViewJob(auth.session, ownerId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ job: serializeJobForClient(job) });
}
