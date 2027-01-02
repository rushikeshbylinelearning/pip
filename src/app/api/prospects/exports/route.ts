import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_EXPORT);
  if (auth.response) return auth.response;
  const session = auth.session;

  const rows = await prisma.prospectExport.findMany({
    where:
      session.permissions?.includes("jobs.view_all") || session.access?.isAdmin
        ? {}
        : { userId: session.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { user: { select: { name: true } } },
  });

  return NextResponse.json({
    exports: rows.map((r) => ({
      id: r.id,
      format: r.format,
      status: r.status,
      rowCount: r.rowCount,
      filterSummary: r.filterSummary,
      createdAt: r.createdAt.toISOString(),
      completedAt: r.completedAt?.toISOString() ?? null,
      expiresAt: r.expiresAt.toISOString(),
      userName: r.user.name,
      downloadUrl:
        r.status === "COMPLETED"
          ? `/api/prospects/exports/${r.id}/download`
          : null,
      backgroundJobId: r.backgroundJobId,
    })),
  });
}