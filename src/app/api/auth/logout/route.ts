import { beginApiTiming } from "@/lib/perf-timing";
import { clearSessionCookie } from "@/lib/session-token";
import { NextResponse } from "next/server";

export async function POST() {
  await beginApiTiming();
  const response = NextResponse.json({ ok: true });
  return clearSessionCookie(response);
}