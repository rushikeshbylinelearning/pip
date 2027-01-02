import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { enrichProspect, estimateEnrichCredits } from "@/modules/intelligence/enrich";
import { getProspectById } from "@/modules/prospects/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_ENRICH);
  if (auth.response) return auth.response;
  const { id } = await params;
  const prospect = await getProspectById(auth.session, id);
  if (!prospect) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const paid = await isPaidEnrichmentEnabled();
  if (!paid) {
    return NextResponse.json({ paidEnrichment: false });
  }
  const estimate = await estimateEnrichCredits([id]);
  return NextResponse.json({
    paidEnrichment: true,
    free: estimate.needProvider === 0,
    maxCredits: estimate.maxCredits,
    estimate,
  });
}

export async function POST(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_ENRICH);
  if (auth.response) return auth.response;
  const { id } = await params;
  const result = await enrichProspect(auth.session, id);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json(result);
}
