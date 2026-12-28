import { requireUserApi } from "@/lib/api-user";
import { userCanExport } from "@/lib/export-capability";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const session = auth.session;

  const [users, campaigns, imports, customFields, canExport] = await Promise.all([
    prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.campaign.findMany({
      where: { active: true },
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
    isAdmin: session.role === "ADMIN",
  });
}