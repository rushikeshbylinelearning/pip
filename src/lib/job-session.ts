import { can, loadAccess } from "@/lib/access";
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { PermissionKey } from "@/lib/permissions";

export const ACCESS_REMOVED_MESSAGE =
  "Stopped because this user's access was removed.";

export async function loadJobSession(userId: string): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, active: true, status: true },
  });
  if (!user || !user.active || user.status !== "ACTIVE") {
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
    permissions: access.permissions,
    access,
  };
}

export async function requireJobAccess(
  userId: string,
  permission: PermissionKey,
): Promise<
  | { ok: true; session: SessionUser }
  | { ok: false; message: string }
> {
  const session = await loadJobSession(userId);
  if (!session) {
    return { ok: false, message: ACCESS_REMOVED_MESSAGE };
  }
  if (!(await can(session, permission))) {
    return { ok: false, message: ACCESS_REMOVED_MESSAGE };
  }
  return { ok: true, session };
}
