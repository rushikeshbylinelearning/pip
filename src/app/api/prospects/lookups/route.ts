import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { userCanExport } from "@/lib/export-capability";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_VIEW);
  if (auth.response) return auth.response;
  const session = auth.session;

  const [users, campaigns, imports, customFields, canExport] = await Promise.all([
    prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.campaign.findMany({
      where: {
        active: true,
        ...(session.access &&
        !session.access.isAdmin &&
        session.access.visibility.mode === "CUSTOM"
          ? session.access.visibility.campaignIds.length
            ? { id: { in: session.access.visibility.campaignIds } }
            : { id: "00000000-0000-0000-0000-000000000000" }
          : {}),
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.import.findMany({
      where: { status: { in: ["COMPLETED", "ROLLED_BACK"] } },
      select: { id: true, name: true, status: true, completedAt: true },
      orderBy: { completedAt: "desc" },
      take: 100,
    }),
    prisma.customFieldDef.findMany({
      where: { entity: "PROSPECT" },
      select: { key: true, label: true },
      orderBy: { label: "asc" },
    }),
    userCanExport(session),
  ]);

  return NextResponse.json({
    users,
    campaigns,
    imports,
    customFields,
    canExport,
    isAdmin: Boolean(session.access?.isAdmin),
    permissions: session.permissions ?? [],
  });
}