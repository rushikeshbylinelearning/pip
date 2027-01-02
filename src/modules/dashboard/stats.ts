import { prisma } from "@/lib/db";
import {
  summarizeOrgsByPatternStatus,
  summarizePatternLandscape,
} from "@/modules/intelligence/patterns";
export type DashboardStats = {
  prospectsTotal: number;
  prospectsExact: boolean;
  organizationsTotal: number;
  organizationsExact: boolean;
  emailsByStatus: Record<string, number>;
  prospectsWithoutEmail: number;
  orgsWithDominantPattern: number;
  orgPatternStatus: {
    ACTIVE: number;
    WEAK: number;
    STALE: number;
    CONFLICTED: number;
    noData: number;
  };
  activityByUser: {
    userId: string;
    userName: string;
    count: number;
    currentlyAssigned: number;
    assignedThisWeek: number;
  }[];
  recentImports: {
    id: string;
    name: string;
    status: string;
    createdAt: string;
    totalRows: number;
    processedRows: number;
  }[];
  openDuplicates: number;
  runningJobs: {
    id: string;
    type: string;
    status: string;
    total: number;
    processed: number;
    errors: number;
  }[];
};

const cache = new Map<string, { at: number; data: DashboardStats }>();
const TTL_MS = 60_000;

async function estimateTableRows(table: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ estimate: number }[]>`
    SELECT COALESCE(c.reltuples, 0)::float8 AS estimate
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relname = ${table} AND n.nspname = 'public'
  `;
  return Math.max(0, Math.round(rows[0]?.estimate ?? 0));
}

export async function getDashboardStats(
  session?: import("@/lib/auth").SessionUser,
): Promise<DashboardStats> {
  const cacheKey = session?.id ?? "anon";
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < TTL_MS) {
    return cached.data;
  }

  const visibility = session
    ? await (
        await import("@/modules/prospects/visibility")
      ).prospectVisibilityWhere(session)
    : {};

  const prospectEst = await estimateTableRows("Prospect");
  const orgEst = await estimateTableRows("Organization");
  const restricted = Object.keys(visibility).length > 0;
  const useExactProspects = restricted || prospectEst < 500_000;
  const useExactOrgs = orgEst < 100_000;

  const [
    prospectsTotal,
    organizationsTotal,
    emailGroups,
    prospectsWithoutEmail,
    landscape,
    activityRows,
    assignmentStats,
    recentImports,
    runningJobs,
    openDuplicates,
    orgPatternStatus,
  ] = await Promise.all([
    useExactProspects
      ? prisma.prospect.count({ where: { deletedAt: null, ...visibility } })
      : Promise.resolve(prospectEst),
    useExactOrgs
      ? prisma.organization.count()
      : Promise.resolve(orgEst),
    prisma.prospectEmail.groupBy({
      by: ["status"],
      where: { prospect: { deletedAt: null, ...visibility } },
      _count: { _all: true },
    }),
    prisma.prospect.count({
      where: { deletedAt: null, ...visibility, emails: { none: {} } },
    }),
    summarizePatternLandscape(),
    prisma.$queryRaw<{ userId: string; userName: string; count: bigint }[]>`
      SELECT a."userId", u.name AS "userName", COUNT(*)::bigint AS count
      FROM "Activity" a
      INNER JOIN "User" u ON u.id = a."userId"
      WHERE a."occurredAt" >= NOW() - INTERVAL '7 days'
      GROUP BY a."userId", u.name
      ORDER BY count DESC
      LIMIT 20
    `,
    prisma.$queryRaw<
      {
        userId: string;
        userName: string;
        currentlyAssigned: bigint;
        assignedThisWeek: bigint;
      }[]
    >`
      SELECT
        u.id AS "userId",
        u.name AS "userName",
        COUNT(DISTINCT p.id) FILTER (
          WHERE p."assignedToId" = u.id AND p."deletedAt" IS NULL
        )::bigint AS "currentlyAssigned",
        COUNT(DISTINCT pa.id) FILTER (
          WHERE pa."assignedToId" = u.id
            AND pa."startedAt" >= NOW() - INTERVAL '7 days'
        )::bigint AS "assignedThisWeek"
      FROM "User" u
      LEFT JOIN "Prospect" p ON p."assignedToId" = u.id
      LEFT JOIN "ProspectAssignment" pa ON pa."assignedToId" = u.id
      WHERE u.active = true
      GROUP BY u.id, u.name
      ORDER BY u.name ASC
    `,
    prisma.import.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        name: true,
        status: true,
        createdAt: true,
        totalRows: true,
        processedRows: true,
      },
    }),
    prisma.backgroundJob.findMany({
      where: { status: { in: ["PENDING", "RUNNING"] } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        type: true,
        status: true,
        total: true,
        processed: true,
        errors: true,
      },
    }),
    prisma.duplicateCandidate.count({
      where: {
        status: "OPEN",
        prospectA: { deletedAt: null, ...visibility },
        prospectB: { deletedAt: null, ...visibility },
      },
    }),
    summarizeOrgsByPatternStatus(),
  ]);

  const assignByUser = new Map(
    assignmentStats.map((r) => [
      r.userId,
      {
        currentlyAssigned: Number(r.currentlyAssigned),
        assignedThisWeek: Number(r.assignedThisWeek),
        userName: r.userName,
      },
    ]),
  );

  const activityByUserMap = new Map<
    string,
    {
      userId: string;
      userName: string;
      count: number;
      currentlyAssigned: number;
      assignedThisWeek: number;
    }
  >();

  for (const r of activityRows) {
    const a = assignByUser.get(r.userId);
    activityByUserMap.set(r.userId, {
      userId: r.userId,
      userName: r.userName,
      count: Number(r.count),
      currentlyAssigned: a?.currentlyAssigned ?? 0,
      assignedThisWeek: a?.assignedThisWeek ?? 0,
    });
  }
  for (const [userId, a] of assignByUser) {
    if (!activityByUserMap.has(userId)) {
      activityByUserMap.set(userId, {
        userId,
        userName: a.userName,
        count: 0,
        currentlyAssigned: a.currentlyAssigned,
        assignedThisWeek: a.assignedThisWeek,
      });
    }
  }

  const emailsByStatus: Record<string, number> = {};
  for (const g of emailGroups) {
    emailsByStatus[g.status] = g._count._all;
  }

  const invalidBounced =
    (emailsByStatus.INVALID ?? 0) + (emailsByStatus.BOUNCED ?? 0);

  const data: DashboardStats = {
    prospectsTotal,
    prospectsExact: useExactProspects,
    organizationsTotal,
    organizationsExact: useExactOrgs,
    emailsByStatus: {
      VALID: emailsByStatus.VALID ?? 0,
      CONFIRMED: emailsByStatus.CONFIRMED ?? 0,
      SAFE_TO_SEND:
        (emailsByStatus.VALID ?? 0) + (emailsByStatus.CONFIRMED ?? 0),
      LIKELY: emailsByStatus.LIKELY ?? 0,
      UNVERIFIED: emailsByStatus.UNVERIFIED ?? 0,
      INVALID_BOUNCED: invalidBounced,
      UNKNOWN: emailsByStatus.UNKNOWN ?? 0,
      ACCEPT_ALL: emailsByStatus.ACCEPT_ALL ?? 0,
      WEBMAIL: emailsByStatus.WEBMAIL ?? 0,
      ROLE: emailsByStatus.ROLE ?? 0,
      DISPOSABLE: emailsByStatus.DISPOSABLE ?? 0,
    },
    prospectsWithoutEmail,
    orgsWithDominantPattern: landscape.orgsDominant,
    orgPatternStatus,
    openDuplicates,
    activityByUser: [...activityByUserMap.values()].sort(
      (a, b) => b.count - a.count,
    ),
    recentImports: recentImports.map((i) => ({
      ...i,
      createdAt: i.createdAt.toISOString(),
    })),
    runningJobs,
  };

  cache.set(cacheKey, { at: Date.now(), data });
  return data;
}

export function clearDashboardStatsCache(): void {
  cache.clear();
}