import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getDashboardStats } from "@/modules/dashboard/stats";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_VIEW);
  if (auth.response) return auth.response;

  const stats = await getDashboardStats(auth.session);
  return NextResponse.json({ stats });
}