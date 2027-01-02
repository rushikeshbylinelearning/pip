import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getStagingSummary } from "@/modules/imports/staging/api-data";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_VIEW);
  if (auth.response) return auth.response;

  const { id } = await params;
  const summary = await getStagingSummary(id);
  return NextResponse.json({ summary });
}