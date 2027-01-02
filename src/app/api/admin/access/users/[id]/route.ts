import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  accessHistory,
  createResetLink,
  deactivateWithTakeover,
  getUserAccess,
  reactivateUser,
  saveUserAccess,
  setUserPassword,
  signOutEverywhere,
  viewAccessAs,
} from "@/modules/access/service";
import { PermissionOverrideEffect, VisibilityMode } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;
  const { id } = await params;
  const view = new URL(request.url).searchParams.get("view");
  if (view === "as") return NextResponse.json(await viewAccessAs(id));
  if (view === "history") return NextResponse.json({ history: await accessHistory(id) });
  const detail = await getUserAccess(id);
  if (!detail) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(detail);
}

const saveSchema = z.object({
  roleId: z.string().uuid(),
  teamId: z.string().uuid().nullable().optional(),
  visibility: z.object({
    mode: z.nativeEnum(VisibilityMode),
    showUnassigned: z.boolean().optional(),
    organizationIds: z.array(z.string().uuid()).optional(),
    campaignIds: z.array(z.string().uuid()).optional(),
    countries: z.array(z.string()).optional(),
  }),
  overrides: z.array(
    z.object({
      key: z.string(),
      effect: z.nativeEnum(PermissionOverrideEffect),
      reason: z.string(),
    }),
  ),
});

export async function PATCH(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.USERS_MANAGE);
  if (auth.response) return auth.response;
  const { id } = await params;
  const json = await request.json().catch(() => null);
  const action = json?.action as string | undefined;
  try {
    if (action === "reset") return NextResponse.json(await createResetLink(auth.session, id));
    if (action === "set-password") {
      const password = typeof json.password === "string" ? json.password : "";
      await setUserPassword(auth.session, id, password);
      return NextResponse.json({ ok: true });
    }
    if (action === "signout") {
      await signOutEverywhere(auth.session, id);
      return NextResponse.json({ ok: true });
    }
    if (action === "reactivate") {
      await reactivateUser(auth.session, id);
      return NextResponse.json({ ok: true });
    }
    if (action === "deactivate") {
      await deactivateWithTakeover(auth.session, id, json.takeoverUserId ?? null);
      return NextResponse.json({ ok: true });
    }
    const parsed = saveSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    }
    const saved = await saveUserAccess(auth.session, id, {
      ...parsed.data,
      overrides: parsed.data.overrides.map((o) => ({
        ...o,
        key: o.key as never,
      })),
    });
    return NextResponse.json(saved);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not update access" },
      { status: 400 },
    );
  }
}
