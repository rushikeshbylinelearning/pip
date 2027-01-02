import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;

  const [organizations, campaigns, orgCountries, prospectCountries, users] =
    await Promise.all([
      prisma.organization.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 500,
      }),
      prisma.campaign.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.organization.findMany({
        where: { country: { not: null } },
        distinct: ["country"],
        select: { country: true },
        orderBy: { country: "asc" },
      }),
      prisma.prospect.findMany({
        where: { deletedAt: null, country: { not: null } },
        distinct: ["country"],
        select: { country: true },
        orderBy: { country: "asc" },
      }),
      prisma.user.findMany({
        where: { active: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);

  const countries = [
    ...new Set(
      [...orgCountries, ...prospectCountries]
        .map((row) => row.country)
        .filter((value): value is string => Boolean(value)),
    ),
  ].sort((a, b) => a.localeCompare(b));

  return NextResponse.json({ organizations, campaigns, countries, users });
}
