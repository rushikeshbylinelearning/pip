import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { prospectVisibilityWhere } from "@/modules/prospects/service";
import { activeProspectWhere } from "@/modules/prospects/active-prospect";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.DUPLICATES_VIEW);
  if (auth.response) return auth.response;

  const { id } = await params;
  const visibility = await prospectVisibilityWhere(auth.session);
  const row = await prisma.duplicateCandidate.findFirst({
    where: {
      id,
      prospectA: { ...activeProspectWhere, ...visibility },
      prospectB: { ...activeProspectWhere, ...visibility },
    },
    include: {
      prospectA: { include: { organization: true, emails: true } },
      prospectB: { include: { organization: true, emails: true } },
    },
  });

  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ candidate: row });
}