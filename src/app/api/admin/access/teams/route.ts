import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { listTeams, saveTeam } from "@/modules/access/service";
import { NextResponse } from "next/server";
import { z } from "zod";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;
  return NextResponse.json({ teams: await listTeams() });
}

const schema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1),
  leadUserId: z.string().uuid().nullable().optional(),
  memberIds: z.array(z.string().uuid()),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const team = await saveTeam(auth.session, parsed.data);
  return NextResponse.json({ team });
}
