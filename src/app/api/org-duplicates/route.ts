import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { listOrgDuplicateCandidates } from "@/modules/organizations/duplicates-service";
import { NextResponse } from "next/server";
import { z } from "zod";

const querySchema = z.object({
  status: z.enum(["OPEN", "MERGED", "NOT_DUPLICATE"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export async function GET(request: Request) {
  const auth = await withPermission(PERMISSIONS.DUPLICATES_VIEW);
  if (auth.response) return auth.response;
  const parsed = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }
  const data = await listOrgDuplicateCandidates(parsed.data);
  return NextResponse.json(data);
}