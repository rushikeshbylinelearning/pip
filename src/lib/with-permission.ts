import { can } from "@/lib/access";
import { requireUserApi } from "@/lib/api-user";
import type { PermissionKey } from "@/lib/permissions";
import { NextResponse } from "next/server";

type PermissionOk = {
  session: NonNullable<Awaited<ReturnType<typeof requireUserApi>>["session"]>;
  response: null;
};
type PermissionErr = { session: null; response: NextResponse };

export async function withAuth(): Promise<PermissionOk | PermissionErr> {
  const auth = await requireUserApi();
  if (auth.response) return { session: null, response: auth.response };
  return { session: auth.session, response: null };
}

export async function withPermission(
  key: PermissionKey,
): Promise<PermissionOk | PermissionErr> {
  const auth = await requireUserApi();
  if (auth.response) return { session: null, response: auth.response };
  if (!(await can(auth.session, key))) {
    return {
      session: null,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  return { session: auth.session, response: null };
}

export async function withAnyPermission(
  keys: PermissionKey[],
): Promise<PermissionOk | PermissionErr> {
  const auth = await requireUserApi();
  if (auth.response) return { session: null, response: auth.response };
  for (const key of keys) {
    if (await can(auth.session, key)) {
      return { session: auth.session, response: null };
    }
  }
  return {
    session: null,
    response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
  };
}
