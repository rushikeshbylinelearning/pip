import { requireUserApi } from "@/lib/api-user";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { estimateEnrichCredits } from "@/modules/intelligence/enrich";
import { listProspectIdsForFilter } from "@/modules/prospects/grid-query";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  prospectIds: z.array(z.string().uuid()).optional(),
  filter: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(request: Request) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  let ids = parsed.data.prospectIds ?? [];
  if (!ids.length && parsed.data.filter) {
    ids = await listProspectIdsForFilter(
      auth.session,
      parsed.data.filter as ProspectGridFilter,
      5000,
    );
  }
  const paidEnrichment = await isPaidEnrichmentEnabled();
  if (!paidEnrichment) {
    return NextResponse.json({
      paidEnrichment: false,
      total: ids.length,
      topCandidateOnly: true,
    });
  }
  const estimate = await estimateEnrichCredits(ids);
  return NextResponse.json({ paidEnrichment: true, ...estimate });
}
