import { requireUserApi } from "@/lib/api-user";
import { summarizePatternLandscape } from "@/modules/intelligence/patterns";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;

  const summary = await summarizePatternLandscape();
  return NextResponse.json({ summary });
}