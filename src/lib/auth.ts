import { can, loadAccess, type AccessContext } from "@/lib/access";
import { prisma } from "@/lib/db";
import type { PermissionKey } from "@/lib/permissions";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/session-token";
import type { UserRole } from "@prisma/client";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

export {
  applySessionCookie,
  clearSessionCookie,
  createSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/session-token";
export { hashPassword, verifyPassword } from "@/lib/password";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  /** Compatibility display field. Authorization uses can() / access. */
  role: UserRole;
  isAdmin?: boolean;
  roleName?: string;
  permissions?: PermissionKey[];
  access?: AccessContext | null;
};

const loadSessionUser = cache(
  async (
    userId: string,
    sessionVersion: number,
  ): Promise<SessionUser | null> => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        active: true,
        status: true,
        sessionVersion: true,
      },
    });

    if (!user || !user.active || user.status !== "ACTIVE") {
      return null;
    }
    if (user.sessionVersion !== sessionVersion) {
      return null;
    }

    const access = await loadAccess(user.id);
    if (!access) return null;

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: access.isAdmin ? "ADMIN" : "SALES",
      isAdmin: access.isAdmin,
      roleName: access.roleName,
      permissions: (await import("@/lib/access")).effectivePermissions(access),
      access,
    };
  },
);

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const payload = await verifySessionToken(token);
  if (!payload) {
    return null;
  }

  return loadSessionUser(payload.userId, payload.sessionVersion);
}

export async function requireUser(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  return session;
}

export async function requirePermission(
  key: PermissionKey,
): Promise<SessionUser> {
  const session = await requireUser();
  if (!(await can(session, key))) {
    redirect("/");
  }
  return session;
}

export async function requireAdmin(): Promise<SessionUser> {
  const session = await requireUser();
  if (!session.access?.isAdmin) {
    redirect("/");
  }
  return session;
}

export function sessionCan(session: SessionUser, key: PermissionKey): boolean {
  return Boolean(session.permissions?.includes(key) || session.access?.isAdmin);
}
