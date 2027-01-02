import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { searchOrganizations } from "@/modules/organizations/service";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_VIEW);
  if (auth.response) return auth.response;

  const q = new URL(request.url).searchParams.get("q") ?? "";
  const organizations = await searchOrganizations(q, 25);
  return NextResponse.json({ organizations });
}