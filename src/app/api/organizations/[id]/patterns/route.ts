import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { learnPatternsForOrg } from "@/modules/intelligence/pattern-learn-run";
import { getOrganizationPatternDetail } from "@/modules/organizations/pattern-detail";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_LEARN_PATTERNS);
  if (auth.response) return auth.response;

  const { id } = await params;
  await learnPatternsForOrg(id, "MANUAL");
  const detail = await getOrganizationPatternDetail(id, auth.session);
  if (!detail) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(detail);
}