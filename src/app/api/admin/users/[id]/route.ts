import { requireAdminApi } from "@/lib/api-admin";
import { deactivateUser } from "@/modules/users/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(_request: Request, { params }: Params) {
  const auth = await requireAdminApi();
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
  } catch {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }
}