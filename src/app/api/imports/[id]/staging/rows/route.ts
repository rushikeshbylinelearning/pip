import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { listStagingRows } from "@/modules/imports/staging/api-data";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_VIEW);
  if (auth.response) return auth.response;

  const { id } = await params;
  const url = new URL(request.url);
  const filter = (url.searchParams.get("filter") ??
    "NEW") as Parameters<typeof listStagingRows>[1];
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));

  const data = await listStagingRows(id, filter, page);
  return NextResponse.json(data);
}