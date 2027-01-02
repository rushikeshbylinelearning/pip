import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  cloneRole,
  deleteRole,
  listRoles,
  saveRolePermissions,
} from "@/modules/access/service";
import { NextResponse } from "next/server";
import { z } from "zod";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.PERMISSIONS_MANAGE);
  if (auth.response) return auth.response;
  return NextResponse.json({ roles: await listRoles() });
}

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.PERMISSIONS_MANAGE);
  if (auth.response) return auth.response;
  const json = await request.json().catch(() => null);
  try {
    if (json?.action === "clone") {
      const role = await cloneRole(auth.session, json.roleId, json.name);
      return NextResponse.json({ role });
    }
    if (json?.action === "delete") {
      await deleteRole(auth.session, json.roleId, json.moveToRoleId);
      return NextResponse.json({ ok: true });
    }
    const parsed = z
      .object({ roleId: z.string().uuid(), permissions: z.array(z.string()) })
      .safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    }
    await saveRolePermissions(
      auth.session,
      parsed.data.roleId,
      parsed.data.permissions as never,
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not update role" },
      { status: 400 },
    );
  }
}
