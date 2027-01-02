import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { listUsers } from "@/modules/users/service";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;

  const users = await listUsers();
  return NextResponse.json({ users });
}

export async function POST() {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;
  return NextResponse.json(
    { error: "Create users from Users & access so they receive a setup link." },
    { status: 410 },
  );
}
