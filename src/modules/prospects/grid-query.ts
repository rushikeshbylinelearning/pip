import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { prospectVisibilitySql, visibilityIsRestricted } from "./visibility";
import type {
  ProspectGridFilter,
  ProspectGridQueryInput,
  ProspectGridResult,
  ProspectGridRow,
  SortModelItem,
} from "./grid-types";

function asQueryInput(
  filter: ProspectGridFilter & {
    sortModel?: SortModelItem[];
    filterModel?: ProspectGridQueryInput["filterModel"];
  },
): ProspectGridQueryInput {
  return {
    startRow: 0,
    endRow: 0,
    sortModel: filter.sortModel ?? [],
    filterModel: filter.filterModel ?? {},
    q: filter.q,
    status: filter.status,
    organizationId: filter.organizationId,
    assignedToId: filter.assignedToId,
    previouslyAssignedToId: filter.previouslyAssignedToId,
    emailStatus: filter.emailStatus,
    verificationStale: filter.verificationStale,
    campaignId: filter.campaignId,
    importId: filter.importId,
    noActivityDays: filter.noActivityDays,
  };
}

const MAX_PAGE_SIZE = 200;

const SORT_WHITELIST: Record<string, string> = {
  firstName: `p."firstName"`,
  lastName: `p."lastName"`,
  title: `p."title"`,
  organizationName: `o."name"`,
  email: `pe_primary.email`,
  emailStatus: `pe_primary.status`,
  linkedinUrl: `p."linkedinUrl"`,
  location: `p."location"`,
  status: `p."status"`,
  assignedToName: `u."name"`,
  lastActivityAt: `act."lastActivityAt"`,
  updatedAt: `p."updatedAt"`,
  seniority: `p.seniority`,
  visitType: `p."visitType"`,
  orgIndustry: `o.industry`,
  sourceDate: `p."sourceDate"`,
};

function buildOrderBy(sortModel: SortModelItem[]): Prisma.Sql {
  if (!sortModel.length) {
    return Prisma.raw(`ORDER BY p."updatedAt" DESC, p.id`);
  }
  const parts: string[] = [];
  for (const item of sortModel) {
    const col = SORT_WHITELIST[item.colId];
    if (!col) continue;
    parts.push(`${col} ${item.sort === "asc" ? "ASC" : "DESC"}`);
  }
  if (!parts.length) {
    return Prisma.raw(`ORDER BY p."updatedAt" DESC, p.id`);
  }
  parts.push(`p.id ASC`);
  return Prisma.raw(`ORDER BY ${parts.join(", ")}`);
}

function searchClause(q: string): Prisma.Sql {
  const trimmed = q.trim();
  const lower = trimmed.toLowerCase();
  if (!lower) return Prisma.sql``;

  if (lower.includes("linkedin.com")) {
    const pattern = `%${lower.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
    return Prisma.sql`AND p."normalizedLinkedin" ILIKE ${pattern}`;
  }

  if (lower.includes("@")) {
    const safe = lower.replace(/%/g, "\\%").replace(/_/g, "\\_");
  const prefix = `${safe}%`;
    const domainPart = lower.startsWith("@")
      ? lower.slice(1)
      : lower.includes("@")
        ? lower.slice(lower.indexOf("@") + 1)
        : "";
    const domainPattern = domainPart ? `%@${domainPart}%` : null;

    if (domainPattern) {
      return Prisma.sql`AND EXISTS (
        SELECT 1 FROM "ProspectEmail" pe_s
        WHERE pe_s."prospectId" = p.id
          AND (
            pe_s."normalizedEmail" LIKE ${prefix}
            OR pe_s."normalizedEmail" LIKE ${domainPattern}
          )
      )`;
    }
    return Prisma.sql`AND EXISTS (
      SELECT 1 FROM "ProspectEmail" pe_s
      WHERE pe_s."prospectId" = p.id
        AND pe_s."normalizedEmail" LIKE ${prefix}
    )`;
  }

  const pattern = `%${lower.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
  return Prisma.sql`AND (
    p."fullName" ILIKE ${pattern}
    OR o.name ILIKE ${pattern}
  )`;
}

function filterModelClauses(
  filterModel: ProspectGridQueryInput["filterModel"],
): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  for (const [colId, model] of Object.entries(filterModel)) {
    const text = model.filter != null ? String(model.filter).trim() : "";
    if (!text) continue;
    const pattern = `%${text.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
    switch (colId) {
      case "firstName":
        parts.push(Prisma.sql`AND p."firstName" ILIKE ${pattern}`);
        break;
      case "lastName":
        parts.push(Prisma.sql`AND p."lastName" ILIKE ${pattern}`);
        break;
      case "title":
        parts.push(Prisma.sql`AND p."title" ILIKE ${pattern}`);
        break;
      case "organizationName":
        parts.push(Prisma.sql`AND o.name ILIKE ${pattern}`);
        break;
      case "location":
        parts.push(Prisma.sql`AND p."location" ILIKE ${pattern}`);
        break;
      default:
        break;
    }
  }
  if (!parts.length) return Prisma.sql``;
  return Prisma.sql`${Prisma.join(parts, " ")}`;
}

export function hasNarrowingFilters(
  input: ProspectGridQueryInput,
  visibilityRestricted: boolean,
): boolean {
  if (visibilityRestricted) return true;
  if (input.q?.trim()) return true;
  if (input.status) return true;
  if (input.organizationId) return true;
  if (input.assignedToId) return true;
  if (input.previouslyAssignedToId) return true;
  if (input.emailStatus) return true;
  if (input.verificationStale) return true;
  if (input.campaignId) return true;
  if (input.importId) return true;
  if (input.noActivityDays != null && input.noActivityDays > 0) return true;
  if (Object.keys(input.filterModel).length > 0) return true;
  return false;
}

async function visibilitySql(session: SessionUser): Promise<Prisma.Sql> {
  return prospectVisibilitySql(session);
}

function baseFromJoin(): Prisma.Sql {
  return Prisma.sql`
    FROM "Prospect" p
    LEFT JOIN "Organization" o ON o.id = p."organizationId"
    LEFT JOIN "Organization" parent_o ON parent_o.id = o."parentId"
    LEFT JOIN LATERAL (
      SELECT string_agg(d.domain, ', ' ORDER BY d."isPrimary" DESC, d.domain) AS domains
      FROM "OrganizationDomain" d
      WHERE d."organizationId" = o.id AND d."isCurrent" = true
    ) org_dom ON true
    LEFT JOIN "User" u ON u.id = p."assignedToId"
    LEFT JOIN LATERAL (
      SELECT pe.email, pe.status
      FROM "ProspectEmail" pe
      WHERE pe."prospectId" = p.id
      ORDER BY pe."isPrimary" DESC, pe."createdAt" ASC
      LIMIT 1
    ) pe_primary ON true
    LEFT JOIN LATERAL (
      SELECT MAX(a."occurredAt") AS "lastActivityAt"
      FROM "Activity" a
      WHERE a."prospectId" = p.id
    ) act ON true
    LEFT JOIN LATERAL (
      SELECT c.name
      FROM "CampaignProspect" cp
      INNER JOIN "Campaign" c ON c.id = cp."campaignId"
      WHERE cp."prospectId" = p.id
      ORDER BY cp."addedAt" DESC
      LIMIT 1
    ) camp ON true
  `;
}

function filterSql(
  input: ProspectGridQueryInput,
  visibility: Prisma.Sql,
): Prisma.Sql {
  const clauses: Prisma.Sql[] = [
    Prisma.sql`WHERE p."deletedAt" IS NULL AND p."mergedIntoId" IS NULL`,
    visibility,
  ];

  if (input.status) {
    clauses.push(
      Prisma.sql`AND p.status = ${input.status}::"ProspectStatus"`,
    );
  }
  if (input.organizationId) {
    if (input.includeOrgSubsidiaries) {
      clauses.push(Prisma.sql`AND (
        p."organizationId" = ${input.organizationId}::uuid
        OR EXISTS (
          SELECT 1 FROM "Organization" sub
          WHERE sub.id = p."organizationId"
            AND sub."parentId" = ${input.organizationId}::uuid
        )
      )`);
    } else {
      clauses.push(
        Prisma.sql`AND p."organizationId" = ${input.organizationId}::uuid`,
      );
    }
  }
  if (input.assignedToId) {
    clauses.push(
      Prisma.sql`AND p."assignedToId" = ${input.assignedToId}::uuid`,
    );
  }
  if (input.previouslyAssignedToId) {
    clauses.push(Prisma.sql`AND EXISTS (
      SELECT 1 FROM "ProspectAssignment" pa_prev
      WHERE pa_prev."prospectId" = p.id
        AND pa_prev."assignedToId" = ${input.previouslyAssignedToId}::uuid
        AND pa_prev."endedAt" IS NOT NULL
    )`);
  }
  if (input.importId) {
    clauses.push(Prisma.sql`AND p."importId" = ${input.importId}::uuid`);
  }
  if (input.emailStatus) {
    clauses.push(Prisma.sql`AND EXISTS (
      SELECT 1 FROM "ProspectEmail" pe_f
      WHERE pe_f."prospectId" = p.id
        AND pe_f.status = ${input.emailStatus}::"ProspectEmailStatus"
    )`);
  }
  if (input.verificationStale) {
    clauses.push(Prisma.sql`AND EXISTS (
      SELECT 1 FROM "ProspectEmail" pe_stale
      WHERE pe_stale."prospectId" = p.id
        AND pe_stale."nextVerifyAt" IS NOT NULL
        AND pe_stale."nextVerifyAt" <= NOW()
    )`);
  }
  if (input.campaignId) {
    clauses.push(Prisma.sql`AND EXISTS (
      SELECT 1 FROM "CampaignProspect" cp
      WHERE cp."prospectId" = p.id
        AND cp."campaignId" = ${input.campaignId}::uuid
    )`);
  }
  if (input.seniority?.trim()) {
    clauses.push(
      Prisma.sql`AND p.seniority ILIKE ${`%${input.seniority.trim()}%`}`,
    );
  }
  if (input.visitType?.trim()) {
    clauses.push(
      Prisma.sql`AND p."visitType" ILIKE ${`%${input.visitType.trim()}%`}`,
    );
  }
  if (input.industry?.trim()) {
    clauses.push(
      Prisma.sql`AND o.industry ILIKE ${`%${input.industry.trim()}%`}`,
    );
  }
  if (input.noActivityDays != null && input.noActivityDays > 0) {
    clauses.push(Prisma.sql`AND NOT EXISTS (
      SELECT 1 FROM "Activity" a_na
      WHERE a_na."prospectId" = p.id
        AND a_na."occurredAt" >= NOW() - (${input.noActivityDays} * INTERVAL '1 day')
    )`);
  }
  if (input.q?.trim()) {
    clauses.push(searchClause(input.q));
  }
  clauses.push(filterModelClauses(input.filterModel));

  return Prisma.sql`${Prisma.join(clauses, " ")}`;
}

type RawRow = {
  id: string;
  version: number;
  firstName: string;
  lastName: string;
  title: string | null;
  notes: string | null;
  organizationId: string | null;
  organizationName: string | null;
  email: string | null;
  emailStatus: ProspectGridRow["emailStatus"];
  linkedinUrl: string | null;
  location: string | null;
  status: ProspectGridRow["status"];
  assignedToId: string | null;
  assignedToName: string | null;
  lastActivityAt: Date | null;
  updatedAt: Date;
  seniority: string | null;
  visitType: string | null;
  isPublisher: boolean | null;
  isAttendee: boolean | null;
  orgIndustry: string | null;
  orgSizeRange: string | null;
  orgWebsite: string | null;
  orgGroupName: string | null;
  orgDomains: string | null;
  campaignName: string | null;
  initialChannel: string | null;
  outreachEmailAccount: string | null;
  sourceDate: Date | null;
  detail1: string | null;
  detail2: string | null;
  linkedinLabel: string | null;
  city: string | null;
  country: string | null;
  customFields: Record<string, unknown> | null;
  raw: Record<string, unknown> | null;
};

const ROW_SELECT = Prisma.sql`
  SELECT
    p.id,
    p.version,
    p."firstName",
    p."lastName",
    p.title,
    p.notes,
    p."organizationId",
    o.name AS "organizationName",
    pe_primary.email,
    pe_primary.status AS "emailStatus",
    p."linkedinUrl",
    p.location,
    p.city,
    p.country,
    p.status,
    p.seniority,
    p."visitType",
    p."isPublisher",
    p."isAttendee",
    p."detail1",
    p."detail2",
    p."initialChannel",
    p."outreachEmailAccount",
    p."sourceDate",
    p."linkedinLabel",
    p."customFields",
    p.raw,
    o.industry AS "orgIndustry",
    o."sizeRange" AS "orgSizeRange",
    o.website AS "orgWebsite",
    parent_o.name AS "orgGroupName",
    org_dom.domains AS "orgDomains",
    camp.name AS "campaignName",
    p."assignedToId",
    u.name AS "assignedToName",
    act."lastActivityAt",
    p."updatedAt"
`;

function mapRawRow(r: RawRow): ProspectGridRow {
  return {
    id: r.id,
    version: r.version,
    firstName: r.firstName,
    lastName: r.lastName,
    title: r.title,
    notes: r.notes,
    organizationId: r.organizationId,
    organizationName: r.organizationName,
    email: r.email,
    emailStatus: r.emailStatus,
    linkedinUrl: r.linkedinUrl,
    location: r.location,
    status: r.status,
    assignedToId: r.assignedToId,
    assignedToName: r.assignedToName,
    lastActivityAt: r.lastActivityAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
    seniority: r.seniority,
    visitType: r.visitType,
    isPublisher: r.isPublisher,
    isAttendee: r.isAttendee,
    orgIndustry: r.orgIndustry,
    orgSizeRange: r.orgSizeRange,
    orgWebsite: r.orgWebsite,
    orgGroupName: r.orgGroupName,
    orgDomains: r.orgDomains,
    campaignName: r.campaignName,
    initialChannel: r.initialChannel,
    outreachEmailAccount: r.outreachEmailAccount,
    sourceDate: r.sourceDate?.toISOString() ?? null,
    detail1: r.detail1,
    detail2: r.detail2,
    linkedinLabel: r.linkedinLabel,
    city: r.city,
    country: r.country,
    customFields: r.customFields,
    raw: r.raw,
  };
}

export async function getProspectGridRowById(
  session: SessionUser,
  id: string,
): Promise<ProspectGridRow | null> {
  const visibility = await visibilitySql(session);
  const where = Prisma.sql`${Prisma.join(
    [
      Prisma.sql`WHERE p."deletedAt" IS NULL AND p."mergedIntoId" IS NULL`,
      Prisma.sql`AND p.id = ${id}::uuid`,
      visibility,
    ],
    " ",
  )}`;
  const rows = await prisma.$queryRaw<RawRow[]>`
    ${ROW_SELECT}
    ${baseFromJoin()}
    ${where}
    LIMIT 1
  `;
  const row = rows[0];
  return row ? mapRawRow(row) : null;
}

export async function countMatchingProspects(
  session: SessionUser,
  input: ProspectGridFilter & {
    sortModel?: SortModelItem[];
    filterModel?: ProspectGridQueryInput["filterModel"];
  },
): Promise<number> {
  const visibility = await visibilitySql(session);
  const where = filterSql(asQueryInput(input), visibility);
  const countResult = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    ${baseFromJoin()}
    ${where}
  `;
  return Number(countResult[0]?.count ?? 0);
}

export async function listProspectIdsForFilter(
  session: SessionUser,
  input: ProspectGridFilter & {
    sortModel?: SortModelItem[];
    filterModel?: ProspectGridQueryInput["filterModel"];
  },
  limit: number,
): Promise<string[]> {
  const visibility = await visibilitySql(session);
  const where = filterSql(asQueryInput(input), visibility);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p.id
    ${baseFromJoin()}
    ${where}
    ORDER BY p.id ASC
    LIMIT ${limit}
  `;
  return rows.map((r) => r.id);
}

export type ExportRow = ProspectGridRow;

export async function streamProspectExportRows(
  session: SessionUser,
  input: ProspectGridFilter & {
    sortModel?: SortModelItem[];
    filterModel?: ProspectGridQueryInput["filterModel"];
  },
  batchSize: number,
  onBatch: (rows: ExportRow[]) => Promise<void>,
  onProgress?: (total: number) => Promise<void>,
): Promise<number> {
  const visibility = await visibilitySql(session);
  const where = filterSql(asQueryInput(input), visibility);
  let lastId = "";
  let total = 0;
  for (;;) {
    const idClause =
      lastId === ""
        ? Prisma.sql``
        : Prisma.sql`AND p.id > ${lastId}::uuid`;
    const rows = await prisma.$queryRaw<RawRow[]>`
      ${ROW_SELECT}
      ${baseFromJoin()}
      ${where}
      ${idClause}
      ORDER BY p.id ASC
      LIMIT ${batchSize}
    `;
    if (!rows.length) break;
    lastId = rows[rows.length - 1]!.id;
    const batch: ExportRow[] = rows.map(mapRawRow);
    await onBatch(batch);
    total += rows.length;
    if (onProgress) await onProgress(total);
  }
  return total;
}

export async function queryProspectGrid(
  session: SessionUser,
  input: ProspectGridQueryInput,
): Promise<ProspectGridResult> {
  const limit = Math.min(
    Math.max(input.endRow - input.startRow, 0),
    MAX_PAGE_SIZE,
  );
  const offset = Math.max(input.startRow, 0);

  const visibility = await visibilitySql(session);
  const visibilityRestricted = await visibilityIsRestricted(session);

  const where = filterSql(input, visibility);
  const orderBy = buildOrderBy(input.sortModel);

  const rows = await prisma.$queryRaw<RawRow[]>`
    ${ROW_SELECT}
    ${baseFromJoin()}
    ${where}
    ${orderBy}
    LIMIT ${limit}
    OFFSET ${offset}
  `;

  let lastRow: number;
  if (hasNarrowingFilters(input, visibilityRestricted)) {
    const countResult = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS count
      ${baseFromJoin()}
      ${where}
    `;
    lastRow = Number(countResult[0]?.count ?? 0);
  } else {
    const est = await prisma.$queryRaw<{ estimate: number }[]>`
      SELECT COALESCE(c.reltuples, 0)::float8 AS estimate
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relname = 'Prospect' AND n.nspname = 'public'
    `;
    lastRow = Math.round(est[0]?.estimate ?? 0);
  }

  return {
    rows: rows.map(mapRawRow),
    lastRow,
  };
}

/** For EXPLAIN ANALYZE scripts — same WHERE as grid search. */
export async function explainProspectSearch(
  session: SessionUser,
  q: string,
): Promise<string> {
  const visibility = await visibilitySql(session);
  const where = filterSql({ ...emptyInput(), q }, visibility);
  const orderBy = Prisma.raw(`ORDER BY p."updatedAt" DESC`);
  const result = await prisma.$queryRaw<{ "QUERY PLAN": string }[]>`
    EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
    SELECT p.id
    ${baseFromJoin()}
    ${where}
    ${orderBy}
    LIMIT 200
  `;
  return result.map((r) => r["QUERY PLAN"]).join("\n");
}

function emptyInput(): ProspectGridQueryInput {
  return {
    startRow: 0,
    endRow: 200,
    sortModel: [],
    filterModel: {},
  };
}

const EMAIL_GEN_ELIGIBILITY = Prisma.sql`
  AND NOT EXISTS (
    SELECT 1 FROM "ProspectEmail" pe_ne
    WHERE pe_ne."prospectId" = p.id
  )
  AND o.domain IS NOT NULL
  AND char_length(trim(p."firstName")) >= 2
  AND char_length(trim(p."lastName")) >= 2
`;

export type ProspectEmailGenRow = {
  id: string;
  firstName: string;
  lastName: string;
  organizationId: string;
  domain: string;
};

export async function countProspectsEligibleForEmailGen(
  session: SessionUser,
  input: ProspectGridFilter & {
    sortModel?: SortModelItem[];
    filterModel?: ProspectGridQueryInput["filterModel"];
  },
): Promise<number> {
  const visibility = await visibilitySql(session);
  const where = Prisma.sql`${filterSql(asQueryInput(input), visibility)} ${EMAIL_GEN_ELIGIBILITY}`;
  const rows = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    ${baseFromJoin()}
    ${where}
  `;
  return Number(rows[0]?.count ?? 0);
}

export async function countProspectEmailsForVerification(
  session: SessionUser,
  input: {
    filter?: ProspectGridFilter & {
      sortModel?: SortModelItem[];
      filterModel?: ProspectGridQueryInput["filterModel"];
    };
    prospectEmailIds?: string[];
    prospectIds?: string[];
  },
): Promise<number> {
  if (input.prospectEmailIds?.length) {
    const { prospectVisibilityWhere } = await import("./service");
    const visibilityWhere = await prospectVisibilityWhere(session);
    return prisma.prospectEmail.count({
      where: {
        id: { in: input.prospectEmailIds },
        prospect: { deletedAt: null, ...visibilityWhere },
      },
    });
  }
  if (input.prospectIds?.length) {
    const { prospectVisibilityWhere } = await import("./service");
    const visibilityWhere = await prospectVisibilityWhere(session);
    return prisma.prospectEmail.count({
      where: {
        prospect: {
          id: { in: input.prospectIds },
          deletedAt: null,
          ...visibilityWhere,
        },
      },
    });
  }
  const visibility = await visibilitySql(session);
  const where = filterSql(asQueryInput(input.filter ?? {}), visibility);
  const rows = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(pe.id)::bigint AS count
    ${baseFromJoin()}
    INNER JOIN "ProspectEmail" pe ON pe."prospectId" = p.id
    ${where}
  `;
  return Number(rows[0]?.count ?? 0);
}

export async function listProspectEmailIdsForVerification(
  session: SessionUser,
  input: ProspectGridFilter & {
    sortModel?: SortModelItem[];
    filterModel?: ProspectGridQueryInput["filterModel"];
  },
  options: { limit: number; afterId?: string; prospectIds?: string[] },
): Promise<string[]> {
  const after =
    options.afterId != null
      ? Prisma.sql`AND pe.id > ${options.afterId}::uuid`
      : Prisma.sql``;

  if (options.prospectIds?.length) {
    const { prospectVisibilityWhere } = await import("./service");
    const visibilityWhere = await prospectVisibilityWhere(session);
    const allowed = await prisma.prospect.findMany({
      where: {
        id: { in: options.prospectIds },
        deletedAt: null,
        ...visibilityWhere,
      },
      select: { id: true },
    });
    const ids = allowed.map((p) => p.id);
    if (!ids.length) return [];
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT pe.id
      FROM "ProspectEmail" pe
      INNER JOIN "Prospect" p ON p.id = pe."prospectId"
      WHERE p."deletedAt" IS NULL
        AND p.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
        ${after}
      ORDER BY pe.id ASC
      LIMIT ${options.limit}
    `;
    return rows.map((r) => r.id);
  }

  const visibility = await visibilitySql(session);
  const where = filterSql(asQueryInput(input), visibility);

  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT pe.id
    ${baseFromJoin()}
    INNER JOIN "ProspectEmail" pe ON pe."prospectId" = p.id
    ${where}
    ${after}
    ORDER BY pe.id ASC
    LIMIT ${options.limit}
  `;
  return rows.map((r) => r.id);
}

export async function listProspectsEligibleForEmailGen(
  session: SessionUser,
  input: ProspectGridFilter & {
    sortModel?: SortModelItem[];
    filterModel?: ProspectGridQueryInput["filterModel"];
  },
  options: { limit: number; afterId?: string; ids?: string[] },
): Promise<ProspectEmailGenRow[]> {
  const visibility = await visibilitySql(session);
  const idFilter =
    options.ids?.length
      ? Prisma.sql`AND p.id IN (${Prisma.join(options.ids.map((id) => Prisma.sql`${id}::uuid`))})`
      : options.afterId
        ? Prisma.sql`AND p.id > ${options.afterId}::uuid`
        : Prisma.sql``;

  const where = Prisma.sql`${filterSql(asQueryInput(input), visibility)} ${EMAIL_GEN_ELIGIBILITY} ${idFilter}`;

  return prisma.$queryRaw<ProspectEmailGenRow[]>`
    SELECT
      p.id,
      p."firstName",
      p."lastName",
      p."organizationId",
      o.domain
    ${baseFromJoin()}
    ${where}
    ORDER BY p.id ASC
    LIMIT ${options.limit}
  `;
}