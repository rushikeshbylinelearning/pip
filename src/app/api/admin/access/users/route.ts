import { withPermission } from "@/lib/with-permission";
import { PERMISSION_CATALOG, PERMISSIONS } from "@/lib/permissions";
import { inviteUser, listAccessUsers, listRoles, listTeams } from "@/modules/access/service";
import { VisibilityMode } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;
  const [users, roles, teams] = await Promise.all([
    listAccessUsers(),
    listRoles(),
    listTeams(),
  ]);
  return NextResponse.json({ users, roles, teams, catalog: PERMISSION_CATALOG });
}

const inviteSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  roleId: z.string().uuid(),
  teamId: z.string().uuid().nullable().optional(),
  visibility: z.nativeEnum(VisibilityMode).optional(),
  password: z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : undefined;
    })
    .refine((value) => !value || value.length >= 8, "Password must be at least 8 characters."),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;
  const parsed = inviteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid body" },
      { status: 400 },
    );
  }
  try {
    const result = await inviteUser(auth.session, parsed.data);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not invite user" },
      { status: 400 },
    );
  }
}
