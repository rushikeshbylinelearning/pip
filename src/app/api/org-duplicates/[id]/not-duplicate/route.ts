import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.DUPLICATES_REVIEW);
  if (auth.response) return auth.response;
  const { id } = await params;
  const existing = await prisma.orgDuplicateCandidate.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await prisma.orgDuplicateCandidate.update({
    where: { id },
    data: {
      status: "NOT_DUPLICATE",
      reviewedById: auth.session.id,
      reviewedAt: new Date(),
    },
  });
  return NextResponse.json({ ok: true });
}