import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/db";
import { PERMISSIONS, ROLE_KEYS } from "@/lib/permissions";
import { getProspectVisibility } from "@/modules/settings/service";
import type { UserRole } from "@prisma/client";

const userSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  active: true,
  canExport: true,
  createdAt: true,
  accessRole: { select: { isAdmin: true, permissions: { select: { permission: { select: { key: true } } } } } },
  permissionOverrides: {
    select: {
      effect: true,
      expiresAt: true,
      permission: { select: { key: true } },
    },
  },
} as const;

function effectiveCanExport(user: {
  accessRole: { isAdmin: boolean; permissions: { permission: { key: string } }[] };
  permissionOverrides: { effect: "ALLOW" | "DENY"; expiresAt: Date | null; permission: { key: string } }[];
}): boolean {
  if (user.accessRole.isAdmin) return true;
  const now = Date.now();
  const override = user.permissionOverrides.find(
    (row) =>
      row.permission.key === PERMISSIONS.PROSPECTS_EXPORT &&
      (!row.expiresAt || row.expiresAt.getTime() > now),
  );
  if (override?.effect === "DENY") return false;
  if (override?.effect === "ALLOW") return true;
  return user.accessRole.permissions.some(
    (row) => row.permission.key === PERMISSIONS.PROSPECTS_EXPORT,
  );
}

function toListedUser(user: {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  canExport: boolean;
  createdAt: Date;
  accessRole: { isAdmin: boolean; permissions: { permission: { key: string } }[] };
  permissionOverrides: { effect: "ALLOW" | "DENY"; expiresAt: Date | null; permission: { key: string } }[];
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.accessRole.isAdmin ? ("ADMIN" as const) : ("SALES" as const),
    active: user.active,
    canExport: effectiveCanExport(user),
    createdAt: user.createdAt,
  };
}

export async function listUsers() {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: userSelect,
  });
  return users.map(toListedUser);
}

async function roleIdForLegacy(role: UserRole): Promise<string> {
  const key = role === "ADMIN" ? ROLE_KEYS.ADMIN : ROLE_KEYS.SALES;
  const found = await prisma.role.findUnique({ where: { key }, select: { id: true } });
  if (!found) {
    throw new Error("ROLE_NOT_SEEDED");
  }
  return found.id;
}

export async function createUser(input: {
  email: string;
  name: string;
  password: string;
  role: UserRole;
}) {
  const passwordHash = await hashPassword(input.password);
  const roleId = await roleIdForLegacy(input.role);
  const visibilityMode =
    input.role === "ADMIN" ? "ALL" : await getProspectVisibility();

  const created = await prisma.user.create({
    data: {
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      passwordHash,
      role: input.role,
      roleId,
      active: true,
      status: "ACTIVE",
      visibility: {
        create: {
          mode: visibilityMode,
          showUnassigned: false,
        },
      },
    },
    select: userSelect,
  });
  return toListedUser(created);
}

export class LastAdminError extends Error {
  constructor() {
    super("LAST_ADMIN");
    this.name = "LastAdminError";
  }
}

export async function deactivateUser(userId: string) {
  const { wouldRemoveLastActiveAdmin } = await import("./last-admin");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT u.id FROM "User" u
      INNER JOIN "Role" r ON r.id = u."roleId"
      WHERE r."isAdmin" = true AND u.active = true
      FOR UPDATE
    `;

    const target = await tx.user.findUnique({
      where: { id: userId },
      select: userSelect,
    });
    if (!target) {
      throw new Error("NOT_FOUND");
    }

    const otherActiveAdminCount = await tx.user.count({
      where: {
        active: true,
        id: { not: userId },
        accessRole: { isAdmin: true },
      },
    });
    if (
      wouldRemoveLastActiveAdmin({
        targetRole: target.accessRole.isAdmin ? "ADMIN" : "SALES",
        targetActive: target.active,
        otherActiveAdminCount,
      })
    ) {
      throw new LastAdminError();
    }

    if (!target.active) {
      return toListedUser(target);
    }

    const updated = await tx.user.update({
      where: { id: userId },
      data: {
        active: false,
        status: "DEACTIVATED",
        sessionVersion: { increment: 1 },
      },
      select: userSelect,
    });
    return toListedUser(updated);
  });
}

export async function setUserCanExport(userId: string, canExport: boolean) {
  const permission = await prisma.permission.findUnique({
    where: { key: PERMISSIONS.PROSPECTS_EXPORT },
    select: { id: true },
  });
  if (!permission) {
    throw new Error("PERMISSION_NOT_SEEDED");
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      accessRole: {
        select: {
          isAdmin: true,
          permissions: { select: { permission: { select: { key: true } } } },
        },
      },
    },
  });
  if (!user) {
    throw new Error("NOT_FOUND");
  }

  const roleHasExport = user.accessRole.permissions.some(
    (row) => row.permission.key === PERMISSIONS.PROSPECTS_EXPORT,
  );

  if (canExport) {
    if (!roleHasExport && !user.accessRole.isAdmin) {
      await prisma.userPermissionOverride.upsert({
        where: {
          userId_permissionId: { userId, permissionId: permission.id },
        },
        create: {
          userId,
          permissionId: permission.id,
          effect: "ALLOW",
          reason: "Granted by admin",
        },
        update: {
          effect: "ALLOW",
          reason: "Granted by admin",
          expiresAt: null,
        },
      });
    } else {
      await prisma.userPermissionOverride.deleteMany({
        where: { userId, permissionId: permission.id },
      });
    }
  } else if (roleHasExport || user.accessRole.isAdmin) {
    await prisma.userPermissionOverride.upsert({
      where: {
        userId_permissionId: { userId, permissionId: permission.id },
      },
      create: {
        userId,
        permissionId: permission.id,
        effect: "DENY",
        reason: "Revoked by admin",
      },
      update: {
        effect: "DENY",
        reason: "Revoked by admin",
        expiresAt: null,
      },
    });
  } else {
    await prisma.userPermissionOverride.deleteMany({
      where: { userId, permissionId: permission.id },
    });
  }

  const updated = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: userSelect,
  });
  return toListedUser(updated);
}
