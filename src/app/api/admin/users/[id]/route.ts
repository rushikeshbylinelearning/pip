import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { deactivateUser, LastAdminError } from "@/modules/users/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;

  const { id } = await params;

  if (id === auth.session.id) {
    return NextResponse.json(
      { error: "Cannot deactivate your own account" },
      { status: 400 },
    );
  }

  try {
    const user = await deactivateUser(id);
    return NextResponse.json({ user });
  } catch (error) {
    if (error instanceof LastAdminError) {
      return NextResponse.json(
        { error: "The last active Admin cannot be deactivated." },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }
}