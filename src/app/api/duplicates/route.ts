import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { listDuplicateCandidates } from "@/modules/prospects/duplicates-service";
import { NextResponse } from "next/server";
import { z } from "zod";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  band: z.enum(["strong", "possible"]).optional(),
  status: z.enum(["OPEN", "MERGED", "NOT_DUPLICATE", "IGNORED"]).optional(),
  organizationId: z.string().uuid().optional(),
  detectedBy: z.string().max(120).optional(),
});

export async function GET(request: Request) {
  const auth = await withPermission(PERMISSIONS.DUPLICATES_VIEW);
  if (auth.response) return auth.response;

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = querySchema.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  const result = await listDuplicateCandidates(auth.session, parsed.data);
  return NextResponse.json(result);
}