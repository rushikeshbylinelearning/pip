import { requireUserApi } from "@/lib/api-user";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const paidEnrichment = await isPaidEnrichmentEnabled();
  return NextResponse.json({ paidEnrichment });
}