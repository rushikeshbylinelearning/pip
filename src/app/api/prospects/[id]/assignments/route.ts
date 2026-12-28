import { requireUserApi } from "@/lib/api-user";
import { listProspectAssignmentTimeline } from "@/modules/prospects/assignment-history";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const { id } = await params;

  const entries = await listProspectAssignmentTimeline(id);
  return NextResponse.json({ entries });
}