import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { getProspectPermutationBundle } from "@/modules/intelligence/prospect-permutations-service";
import { findVisibleProspect } from "@/modules/prospects/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_FIND);
  if (auth.response) return auth.response;
  const { id } = await params;
  const visible = await findVisibleProspect(auth.session, id);
  if (!visible) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const domain = url.searchParams.get("domain") ?? undefined;
  const first = url.searchParams.get("first") ?? undefined;
  const middle = url.searchParams.get("middle") ?? undefined;
  const last = url.searchParams.get("last") ?? undefined;

  const bundle = await getProspectPermutationBundle(
    id,
    domain,
    {
      first,
      middle,
      last,
    },
    auth.session,
  );
  if (!bundle) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const paidEnrichment = await isPaidEnrichmentEnabled();
  return NextResponse.json({ ...bundle, paidEnrichment });
}
