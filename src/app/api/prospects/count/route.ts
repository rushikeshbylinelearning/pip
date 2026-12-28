import { requireUserApi } from "@/lib/api-user";
import { parseProspectGridFilterFromSearchParams } from "@/modules/prospects/grid-parse";
import { countMatchingProspects } from "@/modules/prospects/grid-query";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const session = auth.session;

  const filter = parseProspectGridFilterFromSearchParams(
    new URL(request.url).searchParams,
  );
  const count = await countMatchingProspects(session, {
    sortModel: filter.sortModel,
    filterModel: filter.filterModel,
    q: filter.q,
    status: filter.status,
    organizationId: filter.organizationId,
    assignedToId: filter.assignedToId,
    emailStatus: filter.emailStatus,
    campaignId: filter.campaignId,
    importId: filter.importId,
  });
  return NextResponse.json({ count });
}