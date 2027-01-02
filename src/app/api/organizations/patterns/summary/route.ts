import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { summarizePatternLandscape } from "@/modules/intelligence/patterns";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_VIEW);
  if (auth.response) return auth.response;

  const summary = await summarizePatternLandscape();
  return NextResponse.json({ summary });
}