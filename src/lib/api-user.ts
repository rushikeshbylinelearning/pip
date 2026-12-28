import { getSession } from "@/lib/auth";
import { NextResponse } from "next/server";

type UserApiOk = {
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>;
  response: null;
};
type UserApiErr = { session: null; response: NextResponse };

export async function requireUserApi(): Promise<UserApiOk | UserApiErr> {
  const session = await getSession();
  if (!session) {
    return {
      session: null,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  return { session, response: null };
}