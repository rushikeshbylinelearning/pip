import { requireUserApi } from "@/lib/api-user";
import { getDashboardStats } from "@/modules/dashboard/stats";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;

  const stats = await getDashboardStats();
  return NextResponse.json({ stats });
}