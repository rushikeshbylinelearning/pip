import type { SessionUser } from "@/lib/auth";
import { loadAccess, type AccessContext } from "@/lib/access";
import { Prisma } from "@prisma/client";

async function accessFor(session: SessionUser): Promise<AccessContext | null> {
  return session.access ?? (await loadAccess(session.id));
}

export async function prospectVisibilityWhere(
  session: SessionUser,
): Promise<Prisma.ProspectWhereInput> {
  const access = await accessFor(session);
  if (!access || access.isAdmin || access.visibility.mode === "ALL") {
    return {};
  }

  if (access.visibility.mode === "ASSIGNED_ONLY") {
    return { assignedToId: session.id };
  }

  if (access.visibility.mode === "TEAM") {
    const ids = access.teamMemberIds.length ? access.teamMemberIds : [session.id];
    if (access.visibility.showUnassigned) {
      return {
        OR: [{ assignedToId: { in: ids } }, { assignedToId: null }],
      };
    }
    return { assignedToId: { in: ids } };
  }

  const filters: Prisma.ProspectWhereInput[] = [];
  if (access.visibility.organizationIds.length) {
    filters.push({ organizationId: { in: access.visibility.organizationIds } });
  }
  if (access.visibility.campaignIds.length) {
    filters.push({
      campaignProspects: {
        some: { campaignId: { in: access.visibility.campaignIds } },
      },
    });
  }
  if (access.visibility.countries.length) {
    filters.push({
      OR: [
        { country: { in: access.visibility.countries } },
        { organization: { country: { in: access.visibility.countries } } },
      ],
    });
  }
  if (!filters.length) {
    return { id: "00000000-0000-0000-0000-000000000000" };
  }
  return { AND: filters };
}

export async function prospectVisibilitySql(
  session: SessionUser,
): Promise<Prisma.Sql> {
  const access = await accessFor(session);
  if (!access || access.isAdmin || access.visibility.mode === "ALL") {
    return Prisma.sql``;
  }

  if (access.visibility.mode === "ASSIGNED_ONLY") {
    return Prisma.sql`AND p."assignedToId" = ${session.id}::uuid`;
  }

  if (access.visibility.mode === "TEAM") {
    const ids = access.teamMemberIds.length ? access.teamMemberIds : [session.id];
    const idSql = Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));
    if (access.visibility.showUnassigned) {
      return Prisma.sql`AND (p."assignedToId" IN (${idSql}) OR p."assignedToId" IS NULL)`;
    }
    return Prisma.sql`AND p."assignedToId" IN (${idSql})`;
  }

  const parts: Prisma.Sql[] = [];
  if (access.visibility.organizationIds.length) {
    parts.push(
      Prisma.sql`p."organizationId" IN (${Prisma.join(
        access.visibility.organizationIds.map((id) => Prisma.sql`${id}::uuid`),
      )})`,
    );
  }
  if (access.visibility.campaignIds.length) {
    parts.push(
      Prisma.sql`EXISTS (
        SELECT 1 FROM "CampaignProspect" cp
        WHERE cp."prospectId" = p.id
          AND cp."campaignId" IN (${Prisma.join(
            access.visibility.campaignIds.map((id) => Prisma.sql`${id}::uuid`),
          )})
      )`,
    );
  }
  if (access.visibility.countries.length) {
    parts.push(
      Prisma.sql`(
        p.country IN (${Prisma.join(access.visibility.countries)})
        OR EXISTS (
          SELECT 1 FROM "Organization" vis_o
          WHERE vis_o.id = p."organizationId"
            AND vis_o.country IN (${Prisma.join(access.visibility.countries)})
        )
      )`,
    );
  }
  if (!parts.length) {
    return Prisma.sql`AND FALSE`;
  }
  return Prisma.sql`AND ${Prisma.join(parts, " AND ")}`;
}

export async function visibilityIsRestricted(session: SessionUser): Promise<boolean> {
  const access = await accessFor(session);
  if (!access || access.isAdmin) return false;
  return access.visibility.mode !== "ALL";
}
