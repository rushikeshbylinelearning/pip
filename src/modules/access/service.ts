import { createHash, randomBytes } from "node:crypto";
import { can, effectivePermissions, loadAccess } from "@/lib/access";
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_CATALOG,
  PERMISSIONS,
  type PermissionKey,
} from "@/lib/permissions";
import { writeAuditLog } from "@/modules/activity/audit";
import { prospectVisibilityWhere } from "@/modules/prospects/visibility";
import { LastAdminError } from "@/modules/users/service";
import type { PermissionOverrideEffect, VisibilityMode } from "@prisma/client";

export class AccessSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccessSafetyError";
  }
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function newToken() {
  return randomBytes(32).toString("hex");
}

async function audit(
  actorId: string,
  targetId: string,
  action: string,
  oldValues: unknown,
  newValues: unknown,
) {
  await writeAuditLog({
    userId: actorId,
    entityType: "UserAccess",
    entityId: targetId,
    action,
    oldValues: oldValues as object,
    newValues: newValues as object,
  });
}

async function assertCanManage(actor: SessionUser, targetId?: string) {
  if (!(await can(actor, PERMISSIONS.USERS_MANAGE)) && !(await can(actor, PERMISSIONS.PERMISSIONS_MANAGE))) {
    throw new AccessSafetyError("FORBIDDEN");
  }
  if (targetId && actor.id === targetId) {
    throw new AccessSafetyError("You cannot change your own access.");
  }
}

async function assertGrantAllowed(
  actor: SessionUser,
  permission: PermissionKey,
) {
  if (actor.access?.isAdmin) return;
  if (!(await can(actor, permission))) {
    throw new AccessSafetyError("You cannot grant a permission you do not have.");
  }
}

async function assertAdminGrant(actor: SessionUser, roleId: string) {
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (role?.isAdmin && !actor.access?.isAdmin) {
    throw new AccessSafetyError("Only Admins can grant Admin.");
  }
}

async function assertNotLastAdmin(userId: string, nextRoleId?: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { active: true, accessRole: { select: { isAdmin: true } } },
  });
  if (!user?.active || !user.accessRole.isAdmin) return;
  if (nextRoleId) {
    const next = await prisma.role.findUnique({ where: { id: nextRoleId } });
    if (next?.isAdmin) return;
  }
  const others = await prisma.user.count({
    where: { active: true, id: { not: userId }, accessRole: { isAdmin: true } },
  });
  if (others === 0) throw new LastAdminError();
}

export async function listAccessUsers() {
  const users = await prisma.user.findMany({
    orderBy: { name: "asc" },
    include: {
      accessRole: true,
      teamMembership: { include: { team: true } },
      visibility: true,
    },
  });
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    status: u.status,
    active: u.active,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    roleId: u.roleId,
    roleName: u.accessRole.name,
    roleKey: u.accessRole.key,
    teamId: u.teamMembership?.teamId ?? null,
    teamName: u.teamMembership?.team.name ?? null,
    visibility: u.visibility?.mode ?? "ALL",
  }));
}

export async function listRoles() {
  const roles = await prisma.role.findMany({
    orderBy: { name: "asc" },
    include: {
      permissions: { include: { permission: true } },
      _count: { select: { users: true } },
    },
  });
  return roles.map((role) => ({
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    isLocked: role.isLocked,
    isAdmin: role.isAdmin,
    userCount: role._count.users,
    permissions: role.permissions.map((p) => p.permission.key),
  }));
}

export async function listTeams() {
  return prisma.team.findMany({
    orderBy: { name: "asc" },
    include: {
      lead: { select: { id: true, name: true } },
      members: { include: { user: { select: { id: true, name: true, email: true } } } },
    },
  });
}

export async function inviteUser(
  actor: SessionUser,
  input: {
    name: string;
    email: string;
    roleId: string;
    teamId?: string | null;
    visibility?: VisibilityMode;
    password?: string;
  },
) {
  await assertCanManage(actor);
  await assertAdminGrant(actor, input.roleId);
  const sales = await prisma.role.findUnique({ where: { key: "sales" } });
  const roleId = input.roleId || sales?.id;
  if (!roleId) throw new Error("ROLE_NOT_SEEDED");

  const role = await prisma.role.findUnique({ where: { id: roleId } });
  const { getProspectVisibility } = await import("@/modules/settings/service");
  const workspaceDefault = await getProspectVisibility();
  const visibilityMode =
    input.visibility ?? (role?.isAdmin ? "ALL" : workspaceDefault);

  const chosenPassword = input.password?.trim();
  if (chosenPassword && chosenPassword.length < 8) {
    throw new AccessSafetyError("Password must be at least 8 characters.");
  }
  const passwordHash = await hashPassword(chosenPassword || randomBytes(24).toString("hex"));
  const user = await prisma.user.create({
    data: {
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      passwordHash,
      role: "SALES",
      roleId,
      active: true,
      status: chosenPassword ? "ACTIVE" : "INVITED",
      visibility: { create: { mode: visibilityMode } },
    },
  });
  if (input.teamId) {
    await prisma.teamMember.create({
      data: { teamId: input.teamId, userId: user.id },
    });
  }
  if (chosenPassword) {
    await audit(actor.id, user.id, "INVITE", {}, { email: user.email, roleId, passwordSet: true });
    return { userId: user.id, passwordSet: true as const };
  }
  const token = newToken();
  await prisma.accessToken.create({
    data: {
      userId: user.id,
      kind: "SETUP",
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });
  await audit(actor.id, user.id, "INVITE", {}, { email: user.email, roleId });
  return { userId: user.id, setupPath: `/setup?token=${token}` };
}

export async function setUserPassword(actor: SessionUser, userId: string, password: string) {
  await assertCanManage(actor, userId);
  if (password.trim().length < 8) {
    throw new AccessSafetyError("Password must be at least 8 characters.");
  }
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true },
  });
  if (!existing) throw new AccessSafetyError("User not found.");
  const passwordHash = await hashPassword(password.trim());
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        status: existing.status === "INVITED" ? "ACTIVE" : existing.status,
        active: existing.status !== "DEACTIVATED",
        sessionVersion: { increment: 1 },
      },
    }),
    prisma.accessToken.updateMany({
      where: { userId, usedAt: null, kind: { in: ["SETUP", "RESET"] } },
      data: { usedAt: new Date() },
    }),
  ]);
  await audit(actor.id, userId, "SET_PASSWORD", {}, { status: existing.status === "INVITED" ? "ACTIVE" : existing.status });
}

export async function createResetLink(actor: SessionUser, userId: string) {
  await assertCanManage(actor, userId);
  const token = newToken();
  await prisma.accessToken.create({
    data: {
      userId,
      kind: "RESET",
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });
  await audit(actor.id, userId, "RESET_LINK", {}, {});
  return { resetPath: `/reset?token=${token}` };
}

export async function consumeAccessToken(
  token: string,
  kind: "SETUP" | "RESET",
  password: string,
) {
  const row = await prisma.accessToken.findUnique({
    where: { tokenHash: hashToken(token) },
  });
  if (!row || row.kind !== kind || row.usedAt || row.expiresAt < new Date()) {
    throw new AccessSafetyError("This link is invalid or expired.");
  }
  const passwordHash = await hashPassword(password);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: row.userId },
      data: {
        passwordHash,
        status: "ACTIVE",
        active: true,
        sessionVersion: { increment: 1 },
      },
    }),
    prisma.accessToken.update({
      where: { id: row.id },
      data: { usedAt: new Date() },
    }),
  ]);
}

export async function signOutEverywhere(actor: SessionUser, userId: string) {
  await assertCanManage(actor, userId);
  await prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
  });
  await audit(actor.id, userId, "SIGN_OUT_EVERYWHERE", {}, {});
}

export async function reactivateUser(actor: SessionUser, userId: string) {
  await assertCanManage(actor, userId);
  await prisma.user.update({
    where: { id: userId },
    data: { active: true, status: "ACTIVE" },
  });
  await audit(actor.id, userId, "REACTIVATE", { active: false }, { active: true });
}

export async function deactivateWithTakeover(
  actor: SessionUser,
  userId: string,
  takeoverUserId?: string | null,
) {
  await assertCanManage(actor, userId);
  await assertNotLastAdmin(userId);
  if (takeoverUserId) {
    await prisma.prospect.updateMany({
      where: { assignedToId: userId, deletedAt: null },
      data: { assignedToId: takeoverUserId },
    });
  }
  const { deactivateUser } = await import("@/modules/users/service");
  await deactivateUser(userId);
  await audit(
    actor.id,
    userId,
    "DEACTIVATE",
    { active: true },
    { active: false, takeoverUserId: takeoverUserId ?? null },
  );
}

export async function getUserAccess(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      accessRole: { include: { permissions: { include: { permission: true } } } },
      permissionOverrides: { include: { permission: true } },
      visibility: true,
      teamMembership: true,
    },
  });
  if (!user) return null;
  const access = await loadAccess(userId);
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      roleId: user.roleId,
      roleName: user.accessRole.name,
      teamId: user.teamMembership?.teamId ?? null,
    },
    visibility: user.visibility,
    rolePermissions: user.accessRole.permissions.map((p) => p.permission.key),
    overrides: user.permissionOverrides.map((o) => ({
      key: o.permission.key,
      effect: o.effect,
      reason: o.reason,
      expiresAt: o.expiresAt?.toISOString() ?? null,
    })),
    effective: effectivePermissions(access),
    catalog: PERMISSION_CATALOG,
  };
}

export async function saveUserAccess(
  actor: SessionUser,
  userId: string,
  input: {
    roleId: string;
    teamId?: string | null;
    visibility: {
      mode: VisibilityMode;
      showUnassigned?: boolean;
      organizationIds?: string[];
      campaignIds?: string[];
      countries?: string[];
    };
    overrides: { key: PermissionKey; effect: PermissionOverrideEffect; reason: string }[];
  },
) {
  await assertCanManage(actor, userId);
  await assertAdminGrant(actor, input.roleId);
  await assertNotLastAdmin(userId, input.roleId);
  for (const override of input.overrides) {
    if (override.effect === "ALLOW") await assertGrantAllowed(actor, override.key);
  }

  const before = await getUserAccess(userId);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { roleId: input.roleId },
    });
    await tx.userVisibility.upsert({
      where: { userId },
      create: {
        userId,
        mode: input.visibility.mode,
        showUnassigned: input.visibility.showUnassigned ?? false,
        organizationIds: input.visibility.organizationIds ?? [],
        campaignIds: input.visibility.campaignIds ?? [],
        countries: input.visibility.countries ?? [],
      },
      update: {
        mode: input.visibility.mode,
        showUnassigned: input.visibility.showUnassigned ?? false,
        organizationIds: input.visibility.organizationIds ?? [],
        campaignIds: input.visibility.campaignIds ?? [],
        countries: input.visibility.countries ?? [],
      },
    });
    await tx.teamMember.deleteMany({ where: { userId } });
    if (input.teamId) {
      await tx.teamMember.create({ data: { teamId: input.teamId, userId } });
    }
    await tx.userPermissionOverride.deleteMany({ where: { userId } });
    for (const override of input.overrides) {
      const permission = await tx.permission.findUnique({ where: { key: override.key } });
      if (!permission) continue;
      await tx.userPermissionOverride.create({
        data: {
          userId,
          permissionId: permission.id,
          effect: override.effect,
          reason: override.reason || "Changed for this user",
        },
      });
    }
  });
  const after = await getUserAccess(userId);
  await audit(actor.id, userId, "EDIT_ACCESS", before, after);
  return after;
}

export async function saveRolePermissions(
  actor: SessionUser,
  roleId: string,
  permissionKeys: PermissionKey[],
) {
  if (!(await can(actor, PERMISSIONS.PERMISSIONS_MANAGE)) && !actor.access?.isAdmin) {
    throw new AccessSafetyError("FORBIDDEN");
  }
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw new Error("NOT_FOUND");
  if (role.isLocked) throw new AccessSafetyError("Admin is locked.");
  for (const key of permissionKeys) await assertGrantAllowed(actor, key);
  const before = await prisma.rolePermission.findMany({
    where: { roleId },
    include: { permission: true },
  });
  await prisma.rolePermission.deleteMany({ where: { roleId } });
  for (const key of permissionKeys) {
    const permission = await prisma.permission.findUnique({ where: { key } });
    if (!permission) continue;
    await prisma.rolePermission.create({
      data: { roleId, permissionId: permission.id },
    });
  }
  await audit(actor.id, roleId, "EDIT_ROLE", before.map((b) => b.permission.key), permissionKeys);
}

export async function cloneRole(actor: SessionUser, roleId: string, name: string) {
  if (!actor.access?.isAdmin) throw new AccessSafetyError("FORBIDDEN");
  const role = await prisma.role.findUnique({
    where: { id: roleId },
    include: { permissions: true },
  });
  if (!role) throw new Error("NOT_FOUND");
  const created = await prisma.role.create({
    data: {
      key: `custom_${randomBytes(4).toString("hex")}`,
      name,
      description: `Clone of ${role.name}`,
      permissions: {
        create: role.permissions.map((p) => ({ permissionId: p.permissionId })),
      },
    },
  });
  await audit(actor.id, created.id, "CLONE_ROLE", { from: roleId }, { name });
  return created;
}

export async function deleteRole(
  actor: SessionUser,
  roleId: string,
  moveToRoleId: string,
) {
  if (!actor.access?.isAdmin) throw new AccessSafetyError("FORBIDDEN");
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role || role.isSystem) throw new AccessSafetyError("System roles cannot be deleted.");
  await prisma.user.updateMany({ where: { roleId }, data: { roleId: moveToRoleId } });
  await prisma.role.delete({ where: { id: roleId } });
  await audit(actor.id, roleId, "DELETE_ROLE", { roleId }, { moveToRoleId });
}

export async function saveTeam(
  actor: SessionUser,
  input: { id?: string; name: string; leadUserId?: string | null; memberIds: string[] },
) {
  await assertCanManage(actor);
  const team = input.id
    ? await prisma.team.update({
        where: { id: input.id },
        data: { name: input.name, leadUserId: input.leadUserId ?? null },
      })
    : await prisma.team.create({
        data: { name: input.name, leadUserId: input.leadUserId ?? null },
      });
  await prisma.teamMember.deleteMany({ where: { teamId: team.id } });
  for (const userId of input.memberIds) {
    await prisma.teamMember.deleteMany({ where: { userId } });
    await prisma.teamMember.create({ data: { teamId: team.id, userId } });
  }
  await audit(actor.id, team.id, "SAVE_TEAM", {}, input);
  return team;
}

export async function viewAccessAs(userId: string) {
  const detail = await getUserAccess(userId);
  if (!detail) return null;
  const session = {
    id: userId,
    email: detail.user.email,
    name: detail.user.name,
    role: "SALES" as const,
    access: await loadAccess(userId),
  };
  const visibleCount = await prisma.prospect.count({
    where: { deletedAt: null, ...(await prospectVisibilityWhere(session)) },
  });
  const reasons = ALL_PERMISSION_KEYS.map((key) => {
    const allowed = detail.effective.includes(key);
    const override = detail.overrides.find((o) => o.key === key);
    let why = "Not granted by role";
    if (detail.effective.includes(key) && override?.effect === "ALLOW") why = "Allowed for this user";
    else if (override?.effect === "DENY") why = "Denied for this user";
    else if (detail.rolePermissions.includes(key)) why = "From role";
    else if ((session.access?.isAdmin)) why = "Admin";
    return { key, allowed, why };
  });
  return { ...detail, visibleCount, reasons };
}

export async function accessHistory(userId: string) {
  return prisma.auditLog.findMany({
    where: { entityType: "UserAccess", entityId: userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { user: { select: { name: true } } },
  });
}
