import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { queryProspectGrid } from "@/modules/prospects/service";
import {
  ProspectEmailStatus,
  ProspectStatus,
} from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

const sortItemSchema = z.object({
  colId: z.string(),
  sort: z.enum(["asc", "desc"]),
});

const querySchema = z.object({
  startRow: z.coerce.number().int().min(0).default(0),
  endRow: z.coerce.number().int().min(0).default(100),
  sortModel: z.string().optional(),
  filterModel: z.string().optional(),
  q: z.string().optional(),
  status: z.nativeEnum(ProspectStatus).optional(),
  organizationId: z.string().uuid().optional(),
  assignedToId: z.string().uuid().optional(),
  previouslyAssignedToId: z.string().uuid().optional(),
  emailStatus: z.nativeEnum(ProspectEmailStatus).optional(),
  verificationStale: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  campaignId: z.string().uuid().optional(),
  importId: z.string().uuid().optional(),
  noActivityDays: z.coerce.number().int().min(1).max(3650).optional(),
});

function parseJsonParam<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function GET(request: Request) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_VIEW);
  if (auth.response) return auth.response;
  const session = auth.session;

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    startRow: url.searchParams.get("startRow") ?? undefined,
    endRow: url.searchParams.get("endRow") ?? undefined,
    sortModel: url.searchParams.get("sortModel") ?? undefined,
    filterModel: url.searchParams.get("filterModel") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    organizationId: url.searchParams.get("organizationId") ?? undefined,
    assignedToId: url.searchParams.get("assignedToId") ?? undefined,
    previouslyAssignedToId:
      url.searchParams.get("previouslyAssignedToId") ?? undefined,
    emailStatus: url.searchParams.get("emailStatus") ?? undefined,
    verificationStale: url.searchParams.get("verificationStale") ?? undefined,
    campaignId: url.searchParams.get("campaignId") ?? undefined,
    importId: url.searchParams.get("importId") ?? undefined,
    noActivityDays: url.searchParams.get("noActivityDays") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid query", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { startRow, endRow, ...parsedRest } = parsed.data;
  const rest = {
    q: parsedRest.q,
    status: parsedRest.status,
    organizationId: parsedRest.organizationId,
    assignedToId: parsedRest.assignedToId,
    previouslyAssignedToId: parsedRest.previouslyAssignedToId,
    emailStatus: parsedRest.emailStatus,
    verificationStale: parsedRest.verificationStale,
    campaignId: parsedRest.campaignId,
    importId: parsedRest.importId,
    noActivityDays: parsedRest.noActivityDays,
  };

  if (endRow - startRow > 200) {
    return NextResponse.json(
      { error: "Page size cannot exceed 200" },
      { status: 400 },
    );
  }

  const sortModel = z
    .array(sortItemSchema)
    .safeParse(parseJsonParam(url.searchParams.get("sortModel"), []));
  if (!sortModel.success) {
    return NextResponse.json({ error: "Invalid sortModel" }, { status: 400 });
  }

  const filterModel = parseJsonParam<Record<string, unknown>>(
    url.searchParams.get("filterModel"),
    {},
  );

  const result = await queryProspectGrid(session, {
    startRow,
    endRow,
    sortModel: sortModel.data,
    filterModel: filterModel as Record<
      string,
      { filter?: string; filterType?: string; type?: string }
    >,
    ...rest,
    q: rest.q?.trim() || undefined,
  });

  return NextResponse.json(result);
}

const createSchema = z.object({
  firstName: z.string().min(1).max(200),
  lastName: z.string().min(1).max(200),
  title: z.string().max(500).nullable().optional(),
  organizationId: z.string().uuid().nullable().optional(),
  newOrganizationName: z.string().min(1).max(300).nullable().optional(),
  email: z.string().email().nullable().optional(),
  linkedinUrl: z.string().max(500).nullable().optional(),
  confirmDuplicate: z.boolean().optional(),
});

export async function POST(request: Request) {
  const { withPermission } = await import("@/lib/with-permission");
  const auth = await withPermission(PERMISSIONS.PROSPECTS_CREATE);
  if (auth.response) return auth.response;

  const json = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { findCreateDuplicates, createProspect } = await import(
    "@/modules/prospects/create-prospect"
  );
  const duplicates = await findCreateDuplicates(auth.session, parsed.data);
  if (duplicates.length && !parsed.data.confirmDuplicate) {
    return NextResponse.json(
      { error: "Possible duplicate", duplicates },
      { status: 409 },
    );
  }

  const prospect = await createProspect(auth.session, parsed.data);
  return NextResponse.json({ prospect }, { status: 201 });
}