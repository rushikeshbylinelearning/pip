import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getVerificationDashboard } from "@/modules/intelligence/verification-stats";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.EMAILS_VERIFY);
  if (auth.response) return auth.response;
  const data = await getVerificationDashboard(auth.session.id, {
    id: auth.session.id,
    role: auth.session.role,
  });
  return NextResponse.json(data);
}
