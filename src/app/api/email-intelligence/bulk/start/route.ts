import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  countForGenerateJob,
  startGenerateCandidatesJob,
} from "@/modules/intelligence/generate-candidates-job";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  filter: z.record(z.string(), z.unknown()).optional(),
  prospectIds: z.array(z.string().uuid()).optional(),
  confirmLarge: z.boolean().optional(),
});

const LARGE_THRESHOLD = 50_000;

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.EMAILS_BULK);
  if (auth.response) return auth.response;
  const session = auth.session;

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const count = await countForGenerateJob(session, {
    filter: parsed.data.filter as ProspectGridFilter | undefined,
    prospectIds: parsed.data.prospectIds,
  });

  if (count === 0) {
    return NextResponse.json({ error: "No eligible prospects" }, { status: 400 });
  }

  if (count > LARGE_THRESHOLD && !parsed.data.confirmLarge) {
    return NextResponse.json(
      {
        error: "CONFIRM_LARGE",
        count,
        threshold: LARGE_THRESHOLD,
      },
      { status: 400 },
    );
  }

  const jobId = await startGenerateCandidatesJob(session, {
    filter: parsed.data.filter as ProspectGridFilter | undefined,
    prospectIds: parsed.data.prospectIds,
    total: count,
  });

  return NextResponse.json({ jobId, count });
}