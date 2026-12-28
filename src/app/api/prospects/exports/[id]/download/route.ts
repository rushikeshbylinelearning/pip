import { requireExportApi } from "@/lib/export-capability";
import { readExportDownload } from "@/modules/prospects/start-export";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireExportApi();
  if (auth.response) return auth.response;
  const session = auth.session;
  const { id } = await params;

  const isAdmin = session.role === "ADMIN";
  const file = await readExportDownload(id, session.id, isAdmin);
  if (!file) {
    return NextResponse.json({ error: "Not found or expired" }, { status: 404 });
  }

  const contentType =
    file.format === "XLSX"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/csv; charset=utf-8";

  return new Response(file.stream as unknown as ReadableStream, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${file.filename}"`,
    },
  });
}