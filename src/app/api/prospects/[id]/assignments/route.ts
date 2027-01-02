import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { listProspectAssignmentTimeline } from "@/modules/prospects/assignment-history";
import { findVisibleProspect } from "@/modules/prospects/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_VIEW);
  if (auth.response) return auth.response;
  const { id } = await params;

  const prospect = await findVisibleProspect(auth.session, id);
  if (!prospect) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const entries = await listProspectAssignmentTimeline(id);
  return NextResponse.json({ entries });
}
