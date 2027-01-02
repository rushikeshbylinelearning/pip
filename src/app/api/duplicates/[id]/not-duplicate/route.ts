import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { markNotDuplicate } from "@/modules/prospects/duplicates-service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.DUPLICATES_REVIEW);
  if (auth.response) return auth.response;

  const { id } = await params;
  const ok = await markNotDuplicate(auth.session, id);
  if (!ok) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}