import { requireUserApi } from "@/lib/api-user";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const { id } = await params;
  const children = await prisma.organization.findMany({
    where: { parentId: id, mergedIntoId: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      domain: true,
      type: true,
      _count: { select: { prospects: true } },
    },
  });
  return NextResponse.json({ children });
}