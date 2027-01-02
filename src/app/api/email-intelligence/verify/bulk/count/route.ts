import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { countForVerifyJob } from "@/modules/intelligence/verify-emails-job";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  filter: z.record(z.string(), z.unknown()).optional(),
  prospectEmailIds: z.array(z.string().uuid()).optional(),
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

  const count = await countForVerifyJob(session, {
    filter: parsed.data.filter as ProspectGridFilter | undefined,
    prospectEmailIds: parsed.data.prospectEmailIds,
    prospectIds: parsed.data.prospectIds,
  });
  return NextResponse.json({ count });
}