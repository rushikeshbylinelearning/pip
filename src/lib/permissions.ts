export const PERMISSIONS = {
  PROSPECTS_VIEW: "prospects.view",
  PROSPECTS_CREATE: "prospects.create",
  PROSPECTS_EDIT: "prospects.edit",
  PROSPECTS_DELETE: "prospects.delete",
  PROSPECTS_ASSIGN_SELF: "prospects.assign_self",
  PROSPECTS_ASSIGN_ANY: "prospects.assign_any",
  PROSPECTS_MERGE: "prospects.merge",
  PROSPECTS_EXPORT: "prospects.export",
  ORGANIZATIONS_VIEW: "organizations.view",
  ORGANIZATIONS_EDIT: "organizations.edit",
  ORGANIZATIONS_MERGE: "organizations.merge",
  ORGANIZATIONS_MANAGE_DOMAINS: "organizations.manage_domains",
  ORGANIZATIONS_LEARN_PATTERNS: "organizations.learn_patterns",
  CAMPAIGNS_VIEW: "campaigns.view",
  CAMPAIGNS_CREATE: "campaigns.create",
  CAMPAIGNS_EDIT: "campaigns.edit",
  ACTIVITIES_VIEW: "activities.view",
  ACTIVITIES_CREATE: "activities.create",
  EMAILS_FIND: "emails.find",
  EMAILS_VERIFY: "emails.verify",
  EMAILS_ENRICH: "emails.enrich",
  EMAILS_BULK: "emails.bulk",
  EMAILS_EVALUATE: "emails.evaluate",
  IMPORTS_VIEW: "imports.view",
  IMPORTS_CREATE: "imports.create",
  IMPORTS_UNDO: "imports.undo",
  DUPLICATES_VIEW: "duplicates.view",
  DUPLICATES_REVIEW: "duplicates.review",
  DUPLICATES_SCAN: "duplicates.scan",
  MERGES_UNDO: "merges.undo",
  USERS_MANAGE: "users.manage",
  PERMISSIONS_MANAGE: "permissions.manage",
  SETTINGS_MANAGE: "settings.manage",
  AI_SETTINGS_MANAGE: "ai_settings.manage",
  CUSTOM_FIELDS_MANAGE: "custom_fields.manage",
  AUDIT_VIEW: "audit.view",
  JOBS_VIEW_ALL: "jobs.view_all",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const PERMISSION_CATALOG: {
  key: PermissionKey;
  area: string;
  label: string;
}[] = [
  { key: PERMISSIONS.PROSPECTS_VIEW, area: "prospects", label: "View prospects" },
  { key: PERMISSIONS.PROSPECTS_CREATE, area: "prospects", label: "Create prospects" },
  { key: PERMISSIONS.PROSPECTS_EDIT, area: "prospects", label: "Edit prospects" },
  { key: PERMISSIONS.PROSPECTS_DELETE, area: "prospects", label: "Delete prospects" },
  { key: PERMISSIONS.PROSPECTS_ASSIGN_SELF, area: "prospects", label: "Assign prospects to self" },
  { key: PERMISSIONS.PROSPECTS_ASSIGN_ANY, area: "prospects", label: "Assign prospects to anyone" },
  { key: PERMISSIONS.PROSPECTS_MERGE, area: "prospects", label: "Merge prospects" },
  { key: PERMISSIONS.PROSPECTS_EXPORT, area: "exports", label: "Export prospects" },
  { key: PERMISSIONS.ORGANIZATIONS_VIEW, area: "organizations", label: "View organizations" },
  { key: PERMISSIONS.ORGANIZATIONS_EDIT, area: "organizations", label: "Edit organizations" },
  { key: PERMISSIONS.ORGANIZATIONS_MERGE, area: "organizations", label: "Merge organizations" },
  { key: PERMISSIONS.ORGANIZATIONS_MANAGE_DOMAINS, area: "organizations", label: "Manage organization domains" },
  { key: PERMISSIONS.ORGANIZATIONS_LEARN_PATTERNS, area: "organizations", label: "Learn organization email patterns" },
  { key: PERMISSIONS.CAMPAIGNS_VIEW, area: "campaigns", label: "View campaigns" },
  { key: PERMISSIONS.CAMPAIGNS_CREATE, area: "campaigns", label: "Create campaigns" },
  { key: PERMISSIONS.CAMPAIGNS_EDIT, area: "campaigns", label: "Edit campaigns" },
  { key: PERMISSIONS.ACTIVITIES_VIEW, area: "activities", label: "View activities" },
  { key: PERMISSIONS.ACTIVITIES_CREATE, area: "activities", label: "Log activities" },
  { key: PERMISSIONS.EMAILS_FIND, area: "emails", label: "Find emails" },
  { key: PERMISSIONS.EMAILS_VERIFY, area: "emails", label: "Verify emails" },
  { key: PERMISSIONS.EMAILS_ENRICH, area: "emails", label: "Enrich emails" },
  { key: PERMISSIONS.EMAILS_BULK, area: "emails", label: "Run bulk email jobs" },
  { key: PERMISSIONS.EMAILS_EVALUATE, area: "emails", label: "Run email accuracy evaluation" },
  { key: PERMISSIONS.IMPORTS_VIEW, area: "imports", label: "View imports" },
  { key: PERMISSIONS.IMPORTS_CREATE, area: "imports", label: "Import files" },
  { key: PERMISSIONS.IMPORTS_UNDO, area: "imports", label: "Undo imports" },
  { key: PERMISSIONS.DUPLICATES_VIEW, area: "duplicates", label: "View duplicates" },
  { key: PERMISSIONS.DUPLICATES_REVIEW, area: "duplicates", label: "Review duplicates" },
  { key: PERMISSIONS.DUPLICATES_SCAN, area: "duplicates", label: "Scan for duplicates" },
  { key: PERMISSIONS.MERGES_UNDO, area: "duplicates", label: "Undo merges" },
  { key: PERMISSIONS.USERS_MANAGE, area: "users", label: "Manage users" },
  { key: PERMISSIONS.PERMISSIONS_MANAGE, area: "permissions", label: "Manage roles and permissions" },
  { key: PERMISSIONS.SETTINGS_MANAGE, area: "settings", label: "Manage settings" },
  { key: PERMISSIONS.AI_SETTINGS_MANAGE, area: "settings", label: "Manage AI settings" },
  { key: PERMISSIONS.CUSTOM_FIELDS_MANAGE, area: "settings", label: "Manage custom fields" },
  { key: PERMISSIONS.AUDIT_VIEW, area: "audit", label: "View audit history" },
  { key: PERMISSIONS.JOBS_VIEW_ALL, area: "audit", label: "View all background jobs" },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_CATALOG.map((p) => p.key);

export const ROLE_KEYS = {
  ADMIN: "admin",
  SALES_CURRENT: "sales_current",
  MANAGER: "manager",
  SALES: "sales",
  RESEARCHER: "researcher",
} as const;

export const SALES_CURRENT_PERMISSIONS: PermissionKey[] = [
  PERMISSIONS.PROSPECTS_VIEW,
  PERMISSIONS.PROSPECTS_EDIT,
  PERMISSIONS.PROSPECTS_ASSIGN_SELF,
  PERMISSIONS.PROSPECTS_ASSIGN_ANY,
  PERMISSIONS.PROSPECTS_MERGE,
  PERMISSIONS.ORGANIZATIONS_VIEW,
  PERMISSIONS.ORGANIZATIONS_LEARN_PATTERNS,
  PERMISSIONS.CAMPAIGNS_VIEW,
  PERMISSIONS.CAMPAIGNS_CREATE,
  PERMISSIONS.CAMPAIGNS_EDIT,
  PERMISSIONS.ACTIVITIES_VIEW,
  PERMISSIONS.ACTIVITIES_CREATE,
  PERMISSIONS.EMAILS_FIND,
  PERMISSIONS.EMAILS_VERIFY,
  PERMISSIONS.EMAILS_ENRICH,
  PERMISSIONS.EMAILS_BULK,
  PERMISSIONS.DUPLICATES_VIEW,
  PERMISSIONS.DUPLICATES_REVIEW,
];

export const SALES_PERMISSIONS: PermissionKey[] = [
  PERMISSIONS.PROSPECTS_VIEW,
  PERMISSIONS.PROSPECTS_CREATE,
  PERMISSIONS.PROSPECTS_EDIT,
  PERMISSIONS.PROSPECTS_ASSIGN_SELF,
  PERMISSIONS.ORGANIZATIONS_VIEW,
  PERMISSIONS.CAMPAIGNS_VIEW,
  PERMISSIONS.ACTIVITIES_VIEW,
  PERMISSIONS.ACTIVITIES_CREATE,
  PERMISSIONS.EMAILS_FIND,
];

export const MANAGER_PERMISSIONS: PermissionKey[] = ALL_PERMISSION_KEYS.filter(
  (key) =>
    key !== PERMISSIONS.USERS_MANAGE &&
    key !== PERMISSIONS.PERMISSIONS_MANAGE &&
    key !== PERMISSIONS.SETTINGS_MANAGE &&
    key !== PERMISSIONS.AI_SETTINGS_MANAGE &&
    key !== PERMISSIONS.CUSTOM_FIELDS_MANAGE &&
    key !== PERMISSIONS.JOBS_VIEW_ALL,
);

export const RESEARCHER_PERMISSIONS: PermissionKey[] = [
  PERMISSIONS.PROSPECTS_VIEW,
  PERMISSIONS.PROSPECTS_CREATE,
  PERMISSIONS.PROSPECTS_EDIT,
  PERMISSIONS.ORGANIZATIONS_VIEW,
  PERMISSIONS.ORGANIZATIONS_EDIT,
  PERMISSIONS.CAMPAIGNS_VIEW,
  PERMISSIONS.ACTIVITIES_VIEW,
  PERMISSIONS.ACTIVITIES_CREATE,
  PERMISSIONS.EMAILS_FIND,
  PERMISSIONS.IMPORTS_VIEW,
  PERMISSIONS.IMPORTS_CREATE,
  PERMISSIONS.IMPORTS_UNDO,
];

export function isPermissionKey(value: string): value is PermissionKey {
  return (ALL_PERMISSION_KEYS as string[]).includes(value);
}
