import { requireUserApi } from "@/lib/api-user";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const { id } = await params;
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