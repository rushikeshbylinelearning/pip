import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { formatAuditEntry } from "@/modules/prospects/audit-history";
import { getProspectById } from "@/modules/prospects/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_VIEW);
  if (auth.response) return auth.response;
  const session = auth.session;
  const { id } = await params;
  const prospect = await getProspectById(session, id);
  if (!prospect) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor");
  const limit = 40;

  const rows = await prisma.auditLog.findMany({
    where: {
      entityType: "Prospect",
      entityId: id,
      ...(cursor ? { createdAt: { lt: new Date(cursor) } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    include: { user: { select: { name: true } } },
  });

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const entries = slice.map((r) =>
    formatAuditEntry({
      id: r.id,
      createdAt: r.createdAt,
      action: r.action,
      oldValues: r.oldValues,
      newValues: r.newValues,
      userName: r.user.name,
    }),
  );
  const nextCursor = hasMore
    ? slice[slice.length - 1]!.createdAt.toISOString()
    : null;

  return NextResponse.json({ entries, nextCursor });
}