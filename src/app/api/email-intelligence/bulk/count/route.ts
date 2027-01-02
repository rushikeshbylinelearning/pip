import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { estimateAiForProspects } from "@/modules/intelligence/ai/estimate";
import { countForGenerateJob } from "@/modules/intelligence/generate-candidates-job";
import { listProspectsEligibleForEmailGen } from "@/modules/prospects/grid-query";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  filter: z.record(z.string(), z.unknown()).optional(),
  prospectIds: z.array(z.string().uuid()).optional(),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.EMAILS_BULK);
  if (auth.response) return auth.response;
  const session = auth.session;

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const filter = parsed.data.filter as ProspectGridFilter | undefined;
  const count = await countForGenerateJob(session, {
    filter,
    prospectIds: parsed.data.prospectIds,
  });
  const sample = await listProspectsEligibleForEmailGen(session, filter ?? {}, {
    limit: Math.min(count, 2000),
    ids: parsed.data.prospectIds,
  });
  const ai = await estimateAiForProspects(sample);
  return NextResponse.json({ count, ai });
}