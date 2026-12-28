import { requireAdminApi } from "@/lib/api-admin";
import { getImportReviewMeta } from "@/modules/imports/staging/review-meta";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const { id } = await params;
  const meta = await getImportReviewMeta(id);
  return NextResponse.json(meta);
}