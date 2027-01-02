import { withAuth } from "@/lib/with-permission";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withAuth();
  if (auth.response) return auth.response;
  const paidEnrichment = await isPaidEnrichmentEnabled();
  return NextResponse.json({ paidEnrichment });
}