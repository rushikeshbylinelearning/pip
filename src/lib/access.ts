import { prisma } from "@/lib/db";
import {
  ALL_PERMISSION_KEYS,
  isPermissionKey,
  type PermissionKey,
} from "@/lib/permissions";
import type { UserStatus, VisibilityMode } from "@prisma/client";

export type AccessOverride = {
  key: PermissionKey;
  effect: "ALLOW" | "DENY";
  reason: string;
  expiresAt: Date | null;
};

export type AccessVisibility = {
  mode: VisibilityMode;
  showUnassigned: boolean;
  organizationIds: string[];
  campaignIds: string[];
  countries: string[];
};

export type AccessContext = {
  userId: string;
  status: UserStatus;
  active: boolean;
  roleId: string;
  roleKey: string;
  roleName: string;
  isAdmin: boolean;
  permissions: PermissionKey[];
  overrides: AccessOverride[];
  visibility: AccessVisibility;
  teamId: string | null;
  teamMemberIds: string[];
};

const DEFAULT_VISIBILITY: AccessVisibility = {
  mode: "ALL",
  showUnassigned: false,
  organizationIds: [],
  campaignIds: [],
  countries: [],
};

export async function loadAccess(userId: string): Promise<AccessContext | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      active: true,
      status: true,
      roleId: true,
      accessRole: {
        select: {
          id: true,
          key: true,
          name: true,
          isAdmin: true,
          permissions: { select: { permission: { select: { key: true } } } },
        },
      },
      permissionOverrides: {
        select: {
          effect: true,
          reason: true,
          expiresAt: true,
          permission: { select: { key: true } },
        },
      },
      visibility: true,
      teamMembership: {
        select: {
          teamId: true,
          team: { select: { members: { select: { userId: true } } } },
        },
      },
    },
  });

  if (!user) return null;

  const now = Date.now();
  const overrides: AccessOverride[] = [];
  for (const row of user.permissionOverrides) {
    if (!isPermissionKey(row.permission.key)) continue;
    if (row.expiresAt && row.expiresAt.getTime() <= now) continue;
    overrides.push({
      key: row.permission.key,
      effect: row.effect,
      reason: row.reason,
      expiresAt: row.expiresAt,
    });
  }

  const permissions = user.accessRole.permissions
    .map((row) => row.permission.key)
    .filter(isPermissionKey);

  return {
    userId: user.id,
    status: user.status,
    active: user.active,
    roleId: user.roleId,
    roleKey: user.accessRole.key,
    roleName: user.accessRole.name,
    isAdmin: user.accessRole.isAdmin,
    permissions,
    overrides,
    visibility: user.visibility
      ? {
          mode: user.visibility.mode,
          showUnassigned: user.visibility.showUnassigned,
          organizationIds: user.visibility.organizationIds,
          campaignIds: user.visibility.campaignIds,
          countries: user.visibility.countries,
        }
      : DEFAULT_VISIBILITY,
    teamId: user.teamMembership?.teamId ?? null,
    teamMemberIds: user.teamMembership?.team.members.map((m) => m.userId) ?? [],
  };
}

export function effectivePermissions(access: AccessContext | null): PermissionKey[] {
  if (!access || !access.active || access.status !== "ACTIVE") return [];
  if (access.isAdmin) return [...ALL_PERMISSION_KEYS];
  const granted = new Set(access.permissions);
  for (const override of access.overrides) {
    if (override.effect === "DENY") granted.delete(override.key);
    if (override.effect === "ALLOW") granted.add(override.key);
  }
  return [...granted];
}

export function evaluatePermission(
  access: AccessContext | null,
  key: PermissionKey,
): boolean {
  if (!access) return false;
  if (!access.active || access.status !== "ACTIVE") return false;
  if (access.isAdmin) return true;

  const now = Date.now();
  const override = access.overrides.find(
    (row) =>
      row.key === key && (!row.expiresAt || row.expiresAt.getTime() > now),
  );
  if (override?.effect === "DENY") return false;
  if (override?.effect === "ALLOW") return true;
  return access.permissions.includes(key);
}

export async function can(
  session: { id: string; access?: AccessContext | null },
  key: PermissionKey,
): Promise<boolean> {
  const access = session.access ?? (await loadAccess(session.id));
  return evaluatePermission(access, key);
}
