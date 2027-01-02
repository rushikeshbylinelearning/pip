import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

function escapeCsv(v: string): string {
  if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

export async function GET(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_VIEW);
  if (auth.response) return auth.response;

  const { id } = await params;
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") ?? "report";

  const files = await prisma.importFile.findMany({
    where: { importId: id },
    select: { id: true, originalName: true },
  });
  const fileName = new Map(files.map((f) => [f.id, f.originalName]));

  let where: Prisma.ImportStagingRowWhereInput = { importId: id };

  if (kind === "skipped") {
    where = { importId: id, status: "SKIPPED" };
  } else if (kind === "errors") {
    where = {
      importId: id,
      OR: [{ status: "ERROR" }, { errors: { not: Prisma.DbNull } }],
    };
  }

  const rows = await prisma.importStagingRow.findMany({
    where,
    orderBy: [{ fileId: "asc" }, { rowNumber: "asc" }],
    take: kind === "report" ? 500_000 : 100_000,
  });

  const header =
    "file,sheet,row,status,email,linkedin,errors\n";
  const lines = rows.map((r) => {
    const norm = r.normalized as { email?: string; linkedinUrl?: string };
    const errs = r.errors ? JSON.stringify(r.errors) : "";
    return [
      escapeCsv(fileName.get(r.fileId) ?? ""),
      escapeCsv(r.sheetName),
      String(r.rowNumber),
      r.status,
      escapeCsv(norm.email ?? ""),
      escapeCsv(norm.linkedinUrl ?? ""),
      escapeCsv(errs),
    ].join(",");
  });

  const body = header + lines.join("\n");
  const filename =
    kind === "skipped"
      ? "import-skipped.csv"
      : kind === "errors"
        ? "import-errors.csv"
        : "import-validation-report.csv";

  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}