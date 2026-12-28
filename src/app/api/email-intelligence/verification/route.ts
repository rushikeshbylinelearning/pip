import { requireUserApi } from "@/lib/api-user";
import { getVerificationDashboard } from "@/modules/intelligence/verification-stats";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const data = await getVerificationDashboard(auth.session.id);
  return NextResponse.json(data);
}
