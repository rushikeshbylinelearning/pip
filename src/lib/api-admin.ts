import { getSession } from "@/lib/auth";
import { NextResponse } from "next/server";

type AdminApiOk = { session: NonNullable<Awaited<ReturnType<typeof getSession>>>; response: null };
type AdminApiErr = { session: null; response: NextResponse };

export async function requireAdminApi(): Promise<AdminApiOk | AdminApiErr> {
  const session = await getSession();
  if (!session) {
    return {
      session: null,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  if (session.role !== "ADMIN") {
    return {
      session: null,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  return { session, response: null };
}