import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { undoOrgMerge } from "@/modules/organizations/merge";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.MERGES_UNDO);
  if (auth.response) return auth.response;
  const { id } = await params;
  const result = await undoOrgMerge(auth.session, id);
  if (!result.ok) {
    const status =
      result.error === "FORBIDDEN"
        ? 403
        : result.error === "ALREADY_UNDONE"
          ? 409
          : 404;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ ok: true });
}