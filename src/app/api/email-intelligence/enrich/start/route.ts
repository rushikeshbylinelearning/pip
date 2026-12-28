import { requireUserApi } from "@/lib/api-user";
import { startEnrichProspectsJob } from "@/modules/intelligence/enrich-job";
import { estimateEnrichCredits } from "@/modules/intelligence/enrich";
import { listProspectIdsForFilter } from "@/modules/prospects/grid-query";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  prospectIds: z.array(z.string().uuid()).optional(),
  filter: z.record(z.string(), z.unknown()).optional(),
  confirm: z.boolean().optional(),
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
      50_000,
    );
  }
  if (!ids.length) {
    return NextResponse.json({ error: "No prospects" }, { status: 400 });
  }
  const estimate = await estimateEnrichCredits(ids);
  if (!parsed.data.confirm) {
    return NextResponse.json({ error: "CONFIRM_REQUIRED", estimate }, { status: 400 });
  }
  const jobId = await startEnrichProspectsJob(auth.session, {
    prospectIds: ids,
    total: ids.length,
  });
  return NextResponse.json({ jobId, estimate });
}
