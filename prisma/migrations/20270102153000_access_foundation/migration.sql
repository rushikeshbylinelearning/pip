-- Access foundation: roles, permissions, overrides, teams, per-user visibility.
-- Additive only. Old User.role and User.canExport columns stay unused.

CREATE TYPE "UserStatus" AS ENUM ('INVITED', 'ACTIVE', 'DEACTIVATED');
CREATE TYPE "PermissionOverrideEffect" AS ENUM ('ALLOW', 'DENY');
CREATE TYPE "VisibilityMode" AS ENUM ('ALL', 'TEAM', 'ASSIGNED_ONLY', 'CUSTOM');

CREATE TABLE "Role" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Role_key_key" ON "Role"("key");

CREATE TABLE "Permission" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Permission_key_key" ON "Permission"("key");

CREATE TABLE "RolePermission" (
    "roleId" UUID NOT NULL,
    "permissionId" UUID NOT NULL,
    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleId","permissionId")
);

CREATE TABLE "UserPermissionOverride" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "permissionId" UUID NOT NULL,
    "effect" "PermissionOverrideEffect" NOT NULL,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserPermissionOverride_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserPermissionOverride_userId_permissionId_key" ON "UserPermissionOverride"("userId", "permissionId");
CREATE INDEX "UserPermissionOverride_expiresAt_idx" ON "UserPermissionOverride"("expiresAt");

CREATE TABLE "Team" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "leadUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Team_name_key" ON "Team"("name");

CREATE TABLE "TeamMember" (
    "teamId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    CONSTRAINT "TeamMember_pkey" PRIMARY KEY ("teamId","userId")
);
CREATE UNIQUE INDEX "TeamMember_userId_key" ON "TeamMember"("userId");

CREATE TABLE "UserVisibility" (
    "userId" UUID NOT NULL,
    "mode" "VisibilityMode" NOT NULL DEFAULT 'ALL',
    "showUnassigned" BOOLEAN NOT NULL DEFAULT false,
    "organizationIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "campaignIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserVisibility_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "User" ADD COLUMN "roleId" UUID;
ALTER TABLE "User" ADD COLUMN "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE';

INSERT INTO "Role" ("id", "key", "name", "description", "isSystem", "isLocked", "isAdmin", "createdAt", "updatedAt") VALUES
  ('00000000-0000-4000-8000-000000000001', 'admin', 'Admin', 'Full access. Locked.', true, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('00000000-0000-4000-8000-000000000002', 'sales_current', 'Sales (current access)', 'Today''s Sales abilities, kept so existing users do not lose access.', true, false, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('00000000-0000-4000-8000-000000000003', 'manager', 'Manager', 'All data work. No user, permission, or settings administration.', true, false, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('00000000-0000-4000-8000-000000000004', 'sales', 'Sales', 'Standard sales access for new users.', true, false, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('00000000-0000-4000-8000-000000000005', 'researcher', 'Researcher', 'Research, import, and organization editing.', true, false, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "Permission" ("id", "key", "area", "label") VALUES
  ('10000000-0000-4000-8000-000000000001', 'prospects.view', 'prospects', 'View prospects'),
  ('10000000-0000-4000-8000-000000000002', 'prospects.edit', 'prospects', 'Edit prospects'),
  ('10000000-0000-4000-8000-000000000003', 'prospects.delete', 'prospects', 'Delete prospects'),
  ('10000000-0000-4000-8000-000000000004', 'prospects.assign_self', 'prospects', 'Assign prospects to self'),
  ('10000000-0000-4000-8000-000000000005', 'prospects.assign_any', 'prospects', 'Assign prospects to anyone'),
  ('10000000-0000-4000-8000-000000000006', 'prospects.merge', 'prospects', 'Merge prospects'),
  ('10000000-0000-4000-8000-000000000007', 'prospects.export', 'exports', 'Export prospects'),
  ('10000000-0000-4000-8000-000000000008', 'organizations.view', 'organizations', 'View organizations'),
  ('10000000-0000-4000-8000-000000000009', 'organizations.edit', 'organizations', 'Edit organizations'),
  ('10000000-0000-4000-8000-000000000010', 'organizations.merge', 'organizations', 'Merge organizations'),
  ('10000000-0000-4000-8000-000000000011', 'organizations.manage_domains', 'organizations', 'Manage organization domains'),
  ('10000000-0000-4000-8000-000000000012', 'organizations.learn_patterns', 'organizations', 'Learn organization email patterns'),
  ('10000000-0000-4000-8000-000000000013', 'campaigns.view', 'campaigns', 'View campaigns'),
  ('10000000-0000-4000-8000-000000000014', 'campaigns.create', 'campaigns', 'Create campaigns'),
  ('10000000-0000-4000-8000-000000000015', 'campaigns.edit', 'campaigns', 'Edit campaigns'),
  ('10000000-0000-4000-8000-000000000016', 'activities.view', 'activities', 'View activities'),
  ('10000000-0000-4000-8000-000000000017', 'activities.create', 'activities', 'Log activities'),
  ('10000000-0000-4000-8000-000000000018', 'emails.find', 'emails', 'Find emails'),
  ('10000000-0000-4000-8000-000000000019', 'emails.verify', 'emails', 'Verify emails'),
  ('10000000-0000-4000-8000-000000000020', 'emails.enrich', 'emails', 'Enrich emails'),
  ('10000000-0000-4000-8000-000000000021', 'emails.bulk', 'emails', 'Run bulk email jobs'),
  ('10000000-0000-4000-8000-000000000022', 'emails.evaluate', 'emails', 'Run email accuracy evaluation'),
  ('10000000-0000-4000-8000-000000000023', 'imports.view', 'imports', 'View imports'),
  ('10000000-0000-4000-8000-000000000024', 'imports.create', 'imports', 'Import files'),
  ('10000000-0000-4000-8000-000000000025', 'imports.undo', 'imports', 'Undo imports'),
  ('10000000-0000-4000-8000-000000000026', 'duplicates.view', 'duplicates', 'View duplicates'),
  ('10000000-0000-4000-8000-000000000027', 'duplicates.review', 'duplicates', 'Review duplicates'),
  ('10000000-0000-4000-8000-000000000028', 'duplicates.scan', 'duplicates', 'Scan for duplicates'),
  ('10000000-0000-4000-8000-000000000029', 'merges.undo', 'duplicates', 'Undo merges'),
  ('10000000-0000-4000-8000-000000000030', 'users.manage', 'users', 'Manage users'),
  ('10000000-0000-4000-8000-000000000031', 'permissions.manage', 'permissions', 'Manage roles and permissions'),
  ('10000000-0000-4000-8000-000000000032', 'settings.manage', 'settings', 'Manage settings'),
  ('10000000-0000-4000-8000-000000000033', 'ai_settings.manage', 'settings', 'Manage AI settings'),
  ('10000000-0000-4000-8000-000000000034', 'custom_fields.manage', 'settings', 'Manage custom fields'),
  ('10000000-0000-4000-8000-000000000035', 'audit.view', 'audit', 'View audit history'),
  ('10000000-0000-4000-8000-000000000036', 'jobs.view_all', 'audit', 'View all background jobs');

-- Admin: every permission
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT '00000000-0000-4000-8000-000000000001', "id" FROM "Permission";

-- Sales (current access): today's Sales abilities. Export is override-only.
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT '00000000-0000-4000-8000-000000000002', "id" FROM "Permission"
WHERE "key" IN (
  'prospects.view', 'prospects.edit', 'prospects.assign_self', 'prospects.assign_any', 'prospects.merge',
  'organizations.view', 'organizations.learn_patterns',
  'campaigns.view', 'campaigns.create', 'campaigns.edit',
  'activities.view', 'activities.create',
  'emails.find', 'emails.verify', 'emails.enrich', 'emails.bulk',
  'duplicates.view', 'duplicates.review'
);

-- Manager: all data work except user/permission/settings admin and jobs.view_all
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT '00000000-0000-4000-8000-000000000003', "id" FROM "Permission"
WHERE "key" NOT IN (
  'users.manage', 'permissions.manage', 'settings.manage', 'ai_settings.manage', 'custom_fields.manage', 'jobs.view_all'
);

-- Standard Sales: new-user default
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT '00000000-0000-4000-8000-000000000004', "id" FROM "Permission"
WHERE "key" IN (
  'prospects.view', 'prospects.edit', 'prospects.assign_self',
  'organizations.view', 'campaigns.view',
  'activities.view', 'activities.create',
  'emails.find'
);

-- Researcher
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT '00000000-0000-4000-8000-000000000005', "id" FROM "Permission"
WHERE "key" IN (
  'prospects.view', 'prospects.edit',
  'organizations.view', 'organizations.edit',
  'campaigns.view',
  'activities.view', 'activities.create',
  'emails.find',
  'imports.view', 'imports.create', 'imports.undo'
);

UPDATE "User"
SET "roleId" = CASE
  WHEN "role" = 'ADMIN' THEN '00000000-0000-4000-8000-000000000001'::uuid
  ELSE '00000000-0000-4000-8000-000000000002'::uuid
END;

UPDATE "User" SET "status" = CASE WHEN "active" THEN 'ACTIVE'::"UserStatus" ELSE 'DEACTIVATED'::"UserStatus" END;

ALTER TABLE "User" ALTER COLUMN "roleId" SET NOT NULL;

INSERT INTO "UserVisibility" ("userId", "mode", "showUnassigned", "organizationIds", "campaignIds", "countries", "updatedAt")
SELECT
  u."id",
  CASE
    WHEN u."role" = 'ADMIN' THEN 'ALL'::"VisibilityMode"
    WHEN (SELECT "value" #>> '{}' FROM "Setting" WHERE "key" = 'visibility') = 'ASSIGNED_ONLY' THEN 'ASSIGNED_ONLY'::"VisibilityMode"
    ELSE 'ALL'::"VisibilityMode"
  END,
  false,
  ARRAY[]::UUID[],
  ARRAY[]::UUID[],
  ARRAY[]::TEXT[],
  CURRENT_TIMESTAMP
FROM "User" u;

INSERT INTO "UserPermissionOverride" ("id", "userId", "permissionId", "effect", "reason", "createdAt", "updatedAt")
SELECT gen_random_uuid(), u."id", p."id", 'ALLOW'::"PermissionOverrideEffect", 'Migrated', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "User" u
CROSS JOIN "Permission" p
WHERE u."canExport" = true
  AND u."role" <> 'ADMIN'
  AND p."key" = 'prospects.export';

CREATE INDEX "User_roleId_idx" ON "User"("roleId");
CREATE INDEX "User_status_idx" ON "User"("status");
CREATE INDEX IF NOT EXISTS "Prospect_organizationId_idx" ON "Prospect"("organizationId");
CREATE INDEX IF NOT EXISTS "Prospect_country_idx" ON "Prospect"("country");
CREATE INDEX IF NOT EXISTS "Prospect_assignedToId_deletedAt_idx" ON "Prospect"("assignedToId", "deletedAt");
CREATE INDEX IF NOT EXISTS "Organization_country_idx" ON "Organization"("country");

ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserPermissionOverride" ADD CONSTRAINT "UserPermissionOverride_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserPermissionOverride" ADD CONSTRAINT "UserPermissionOverride_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Team" ADD CONSTRAINT "Team_leadUserId_fkey" FOREIGN KEY ("leadUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserVisibility" ADD CONSTRAINT "UserVisibility_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
