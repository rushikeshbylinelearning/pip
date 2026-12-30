import { requireUserApi } from "@/lib/api-user";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { getProspectPermutationBundle } from "@/modules/intelligence/prospect-permutations-service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const { id } = await params;
  const url = new URL(request.url);
  const domain = url.searchParams.get("domain") ?? undefined;
  const first = url.searchParams.get("first") ?? undefined;
  const middle = url.searchParams.get("middle") ?? undefined;
  const last = url.searchParams.get("last") ?? undefined;

  const bundle = await getProspectPermutationBundle(id, domain, {
    first,
    middle,
    last,
  });
  if (!bundle) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const paidEnrichment = await isPaidEnrichmentEnabled();
  return NextResponse.json({ ...bundle, paidEnrichment });
}