import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { prospectVisibilityWhere } from "@/modules/prospects/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_VIEW);
  if (auth.response) return auth.response;
  const { id } = await params;
  const visibility = await prospectVisibilityWhere(auth.session);
  const children = await prisma.organization.findMany({
    where: { parentId: id, mergedIntoId: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      domain: true,
      type: true,
      _count: {
        select: { prospects: { where: { deletedAt: null, ...visibility } } },
      },
    },
  });
  return NextResponse.json({ children });
}