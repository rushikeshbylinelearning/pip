import { requireUserApi } from "@/lib/api-user";
import { learnPatternsForOrg } from "@/modules/intelligence/pattern-learn-run";
import { getOrganizationPatternDetail } from "@/modules/organizations/pattern-detail";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;

  const { id } = await params;
  await learnPatternsForOrg(id, "MANUAL");
  const detail = await getOrganizationPatternDetail(id);
  if (!detail) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(detail);
}