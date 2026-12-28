import { clearSessionCookie } from "@/lib/session-token";
import { NextResponse } from "next/server";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  return clearSessionCookie(response);
}