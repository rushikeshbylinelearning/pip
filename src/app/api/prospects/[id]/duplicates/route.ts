import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getProspectDuplicateCandidates } from "@/modules/prospects/duplicates-service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.DUPLICATES_VIEW);
  if (auth.response) return auth.response;

  const { id } = await params;
  const rows = await getProspectDuplicateCandidates(auth.session, id);
  if (rows === null) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ candidates: rows });
}