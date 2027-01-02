"use client";

import { Avatar } from "@/components/avatar";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useCallback, useEffect, useMemo, useState } from "react";

type UserRow = {
  id: string;
  name: string;
  email: string;
  status: string;
  roleId: string;
  roleName: string;
  teamId: string | null;
  teamName: string | null;
  visibility: string;
  lastLoginAt: string | null;
};

type RoleRow = {
  id: string;
  name: string;
  description: string;
  isLocked: boolean;
  isAdmin: boolean;
  userCount: number;
  permissions: string[];
};

type TeamRow = {
  id: string;
  name: string;
  leadUserId: string | null;
  lead: { id: string; name: string } | null;
  members: { user: { id: string; name: string } }[];
};

type CatalogItem = { key: string; label: string; area: string };

type AccessDetail = {
  user: { id: string; name: string; roleId: string; teamId: string | null };
  visibility: {
    mode?: string;
    showUnassigned?: boolean;
    organizationIds?: string[];
    campaignIds?: string[];
    countries?: string[];
  } | null;
  rolePermissions: string[];
  overrides: { key: string; effect: "ALLOW" | "DENY"; reason: string }[];
  catalog: CatalogItem[];
};

type ViewAsDetail = {
  visibleCount: number;
  reasons: { key: string; allowed: boolean; why: string }[];
};

type HistoryRow = {
  id: string;
  action: string;
  createdAt: string;
  user?: { name: string };
};

type Lookups = {
  organizations: { id: string; name: string }[];
  campaigns: { id: string; name: string }[];
  countries: string[];
  users: { id: string; name: string }[];
};

function grouped(catalog: CatalogItem[]) {
  const map = new Map<string, CatalogItem[]>();
  for (const item of catalog) {
    const list = map.get(item.area) ?? [];
    list.push(item);
    map.set(item.area, list);
  }
  return [...map.entries()];
}

const selectClass =
  "h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground";

function visibilityLabel(mode: string) {
  if (mode === "TEAM") return "Team";
  if (mode === "ASSIGNED_ONLY") return "Assigned only";
  if (mode === "CUSTOM") return "Custom";
  return "Everything";
}

function statusLabel(status: string) {
  if (status === "INVITED") return "Invited";
  if (status === "DEACTIVATED") return "Deactivated";
  return "Active";
}

export function UsersAccessPanel({ currentUserId }: { currentUserId: string }) {
  const [tab, setTab] = useState<"users" | "roles" | "teams">("users");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [lookups, setLookups] = useState<Lookups>({
    organizations: [],
    campaigns: [],
    countries: [],
    users: [],
  });
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [invite, setInvite] = useState({ name: "", email: "", roleId: "", password: "" });
  const [setupLink, setSetupLink] = useState<string | null>(null);
  const [passwordUserId, setPasswordUserId] = useState<string | null>(null);
  const [passwordValue, setPasswordValue] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AccessDetail | null>(null);
  const [viewAs, setViewAs] = useState<ViewAsDetail | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleDraft, setRoleDraft] = useState<string[]>([]);
  const [editingTeam, setEditingTeam] = useState<TeamRow | null>(null);
  const [deactivateId, setDeactivateId] = useState<string | null>(null);
  const [takeoverUserId, setTakeoverUserId] = useState("");
  const [cloneRoleId, setCloneRoleId] = useState<string | null>(null);
  const [cloneName, setCloneName] = useState("");
  const [deleteRoleId, setDeleteRoleId] = useState<string | null>(null);
  const [moveToRoleId, setMoveToRoleId] = useState("");

  const reload = useCallback(async () => {
    const [accessRes, lookupRes] = await Promise.all([
      fetch("/api/admin/access/users"),
      fetch("/api/admin/access/lookups"),
    ]);
    const data = await accessRes.json();
    const lookupData = await lookupRes.json();
    setUsers(data.users ?? []);
    setRoles(data.roles ?? []);
    setTeams(data.teams ?? []);
    setCatalog(data.catalog ?? []);
    setLookups({
      organizations: lookupData.organizations ?? [],
      campaigns: lookupData.campaigns ?? [],
      countries: lookupData.countries ?? [],
      users: lookupData.users ?? [],
    });
    if (data.roles?.[0]) {
      const sales = data.roles.find((r: RoleRow) => r.name === "Sales") ?? data.roles[0];
      setInvite((prev) => (prev.roleId ? prev : { ...prev, roleId: sales.id }));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const filtered = useMemo(
    () =>
      users.filter((u) => {
        const hay = `${u.name} ${u.email} ${u.roleName}`.toLowerCase();
        if (q && !hay.includes(q.toLowerCase())) return false;
        if (roleFilter && u.roleId !== roleFilter) return false;
        if (statusFilter && u.status !== statusFilter) return false;
        return true;
      }),
    [users, q, roleFilter, statusFilter],
  );

  async function openEdit(id: string) {
    setEditId(id);
    const [access, as, hist] = await Promise.all([
      fetch(`/api/admin/access/users/${id}`).then((r) => r.json()),
      fetch(`/api/admin/access/users/${id}?view=as`).then((r) => r.json()),
      fetch(`/api/admin/access/users/${id}?view=history`).then((r) => r.json()),
    ]);
    setDetail(access);
    setViewAs(as);
    setHistory(hist.history ?? []);
  }

  async function inviteUser() {
    const password = invite.password.trim();
    if (password && password.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    const res = await fetch("/api/admin/access/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: invite.name,
        email: invite.email,
        roleId: invite.roleId,
        ...(password ? { password } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Could not add user");
      return;
    }
    setInvite((prev) => ({ ...prev, name: "", email: "", password: "" }));
    if (data.passwordSet) {
      setSetupLink(null);
      toast.success("User added. They can sign in with that password.");
    } else if (data.setupPath) {
      setSetupLink(`${window.location.origin}${data.setupPath}`);
      toast.success("User invited. Copy the setup link so they can choose a password.");
    }
    await reload();
  }

  async function savePassword(userId: string) {
    if (passwordValue.trim().length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    const res = await fetch(`/api/admin/access/users/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set-password", password: passwordValue }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Could not set password");
      return;
    }
    setPasswordUserId(null);
    setPasswordValue("");
    toast.success("Password saved. They can sign in with it.");
    await reload();
  }

  async function act(id: string, action: string, extra: Record<string, unknown> = {}) {
    const res = await fetch(`/api/admin/access/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Action failed");
      return;
    }
    if (data.resetPath) {
      await navigator.clipboard.writeText(`${window.location.origin}${data.resetPath}`);
      toast.success("Reset link copied");
    } else {
      toast.success("Updated");
    }
    await reload();
  }

  async function deactivate(user: UserRow) {
    setDeactivateId(user.id);
    setTakeoverUserId("");
  }

  async function saveEdit() {
    if (!editId || !detail) return;
    const res = await fetch(`/api/admin/access/users/${editId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roleId: detail.user.roleId,
        teamId: detail.user.teamId,
        visibility: {
          mode: detail.visibility?.mode ?? "ALL",
          showUnassigned: detail.visibility?.showUnassigned ?? false,
          organizationIds: detail.visibility?.organizationIds ?? [],
          campaignIds: detail.visibility?.campaignIds ?? [],
          countries: detail.visibility?.countries ?? [],
        },
        overrides: detail.overrides ?? [],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Could not save access");
      return;
    }
    toast.success("Access saved");
    await reload();
    await openEdit(editId);
  }

  async function saveRole() {
    const role = roles.find((r) => r.id === editingRoleId);
    if (!role) return;
    const res = await fetch("/api/admin/access/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roleId: role.id, permissions: roleDraft }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Could not save role");
      return;
    }
    toast.success("Role saved");
    setEditingRoleId(null);
    await reload();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & access"
        description="Invite people, set roles and teams, and control what each person can do and see."
        breadcrumbs={[
          { label: "Admin", href: "/admin/users" },
          { label: "Users & access" },
        ]}
      />

      <div className="flex gap-1 rounded-lg border border-border bg-muted/40 p-1 w-fit">
        {(["users", "roles", "teams"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn(
              "rounded-md px-4 py-1.5 text-sm font-medium transition-colors",
              tab === key
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {key[0]!.toUpperCase() + key.slice(1)}
          </button>
        ))}
      </div>

      {tab === "users" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Add user</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_220px] items-center gap-3">
                <Input placeholder="Name" value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} />
                <Input placeholder="Email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
                <select
                  className={selectClass}
                  value={invite.roleId}
                  onChange={(e) => setInvite({ ...invite, roleId: e.target.value })}
                >
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>{role.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <Input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Password (optional, min 8)"
                  value={invite.password}
                  onChange={(e) => setInvite({ ...invite, password: e.target.value })}
                />
                <Button onClick={() => void inviteUser()}>Add user</Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Set a password of at least 8 characters so they can sign in now. Leave it blank to get a setup link instead.
              </p>
              {setupLink ? (
                <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                  <span className="shrink-0 text-muted-foreground">Setup link</span>
                  <code className="min-w-0 flex-1 truncate">{setupLink}</code>
                  <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(setupLink)}>
                    Copy
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base">People</CardTitle>
              <span className="text-sm text-muted-foreground">{filtered.length} of {users.length}</span>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-[minmax(240px,1fr)_220px_180px] gap-3">
                <Input placeholder="Search name, email, or role" value={q} onChange={(e) => setQ(e.target.value)} />
                <select
                  className={selectClass}
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                >
                  <option value="">All roles</option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>{role.name}</option>
                  ))}
                </select>
                <select
                  className={selectClass}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="INVITED">Invited</option>
                  <option value="DEACTIVATED">Deactivated</option>
                </select>
              </div>

              {passwordUserId ? (
                <div className="flex items-end gap-3 rounded-md border p-3">
                  <label className="min-w-0 flex-1 text-sm">
                    Set password for {users.find((u) => u.id === passwordUserId)?.name}
                    <Input
                      className="mt-1"
                      type="password"
                      autoComplete="new-password"
                      placeholder="New password (min 8)"
                      value={passwordValue}
                      onChange={(e) => setPasswordValue(e.target.value)}
                    />
                  </label>
                  <Button size="sm" onClick={() => void savePassword(passwordUserId)}>
                    Save password
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPasswordUserId(null);
                      setPasswordValue("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}

              {deactivateId ? (
                <div className="flex items-end gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-sm">
                      Deactivate {users.find((u) => u.id === deactivateId)?.name}? Choose who should take over their prospects.
                    </p>
                    <select
                      className={cn(selectClass, "w-full")}
                      value={takeoverUserId}
                      onChange={(e) => setTakeoverUserId(e.target.value)}
                    >
                      <option value="">Keep current assignment</option>
                      {lookups.users
                        .filter((row) => row.id !== deactivateId)
                        .map((row) => (
                          <option key={row.id} value={row.id}>{row.name}</option>
                        ))}
                    </select>
                  </div>
                  <Button
                    size="sm"
                    onClick={async () => {
                      await act(deactivateId, "deactivate", {
                        takeoverUserId: takeoverUserId || null,
                      });
                      setDeactivateId(null);
                    }}
                  >
                    Confirm deactivate
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setDeactivateId(null)}>
                    Cancel
                  </Button>
                </div>
              ) : null}

              <div className="overflow-x-auto rounded-md border">
                <table className="w-full min-w-[960px] text-sm">
                  <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">User</th>
                      <th className="px-3 py-2.5 font-medium">Role</th>
                      <th className="px-3 py-2.5 font-medium">Team</th>
                      <th className="px-3 py-2.5 font-medium">Can see</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Last login</th>
                      <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filtered.map((user) => (
                      <tr
                        key={user.id}
                        className={cn(
                          "align-middle",
                          editId === user.id ? "bg-muted/40" : "hover:bg-muted/20",
                        )}
                      >
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-3">
                            <Avatar name={user.name} />
                            <div className="min-w-0">
                              <div className="font-medium">{user.name}</div>
                              <div className="truncate text-xs text-muted-foreground">{user.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">{user.roleName}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">{user.teamName ?? "No team"}</td>
                        <td className="px-3 py-2.5">{visibilityLabel(user.visibility)}</td>
                        <td className="px-3 py-2.5">
                          <Badge variant={user.status === "ACTIVE" ? "secondary" : "outline"}>
                            {statusLabel(user.status)}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {user.lastLoginAt
                            ? new Date(user.lastLoginAt).toLocaleString(undefined, {
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              })
                            : "Never"}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="outline" disabled={user.id === currentUserId} onClick={() => void openEdit(user.id)}>
                              Edit access
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={user.id === currentUserId}
                              onClick={() => {
                                setPasswordUserId(user.id);
                                setPasswordValue("");
                                setDeactivateId(null);
                              }}
                            >
                              Set password
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => void act(user.id, "reset")}>
                              Reset link
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => void act(user.id, "signout")}>
                              Sign out
                            </Button>
                            {user.status === "DEACTIVATED" ? (
                              <Button size="sm" onClick={() => void act(user.id, "reactivate")}>Reactivate</Button>
                            ) : (
                              <Button size="sm" variant="ghost" disabled={user.id === currentUserId} onClick={() => void deactivate(user)}>
                                Deactivate
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                          No users match these filters.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {detail ? (
            <Card>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle>Edit access — {detail.user.name}</CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {detail.user.name} will use {roles.find((r) => r.id === detail.user.roleId)?.name}, see{" "}
                    {visibilityLabel(detail.visibility?.mode ?? "ALL")}, with {(detail.overrides ?? []).length} change(s) for this user.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setDetail({ ...detail, overrides: [] })}>
                    Reset to role
                  </Button>
                  <Button size="sm" onClick={() => void saveEdit()}>Save access</Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditId(null);
                      setDetail(null);
                      setViewAs(null);
                      setHistory([]);
                    }}
                  >
                    Close
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-6">
                  <div className="space-y-5">
                    <div className="grid grid-cols-3 gap-3">
                      <label className="block text-sm">
                        Role
                        <select
                          className={cn(selectClass, "mt-1 w-full")}
                          value={detail.user.roleId}
                          onChange={(e) => setDetail({ ...detail, user: { ...detail.user, roleId: e.target.value } })}
                        >
                          {roles.map((role) => (
                            <option key={role.id} value={role.id}>{role.name}</option>
                          ))}
                        </select>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {roles.find((r) => r.id === detail.user.roleId)?.description}
                        </span>
                      </label>
                      <label className="block text-sm">
                        Team
                        <select
                          className={cn(selectClass, "mt-1 w-full")}
                          value={detail.user.teamId ?? ""}
                          onChange={(e) =>
                            setDetail({
                              ...detail,
                              user: { ...detail.user, teamId: e.target.value || null },
                            })
                          }
                        >
                          <option value="">No team</option>
                          {teams.map((team) => (
                            <option key={team.id} value={team.id}>{team.name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-sm">
                        What they can see
                        <select
                          className={cn(selectClass, "mt-1 w-full")}
                          value={detail.visibility?.mode ?? "ALL"}
                          onChange={(e) =>
                            setDetail({
                              ...detail,
                              visibility: { ...(detail.visibility ?? {}), mode: e.target.value },
                            })
                          }
                        >
                          <option value="ALL">Everything</option>
                          <option value="TEAM">Their team</option>
                          <option value="ASSIGNED_ONLY">Only assigned to them</option>
                          <option value="CUSTOM">Custom</option>
                        </select>
                      </label>
                    </div>
                    {detail.visibility?.mode === "TEAM" ? (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={Boolean(detail.visibility.showUnassigned)}
                          onChange={(e) =>
                            setDetail({
                              ...detail,
                              visibility: { ...(detail.visibility ?? {}), showUnassigned: e.target.checked },
                            })
                          }
                        />
                        Also show unassigned
                      </label>
                    ) : null}
                    {detail.visibility?.mode === "CUSTOM" ? (
                      <div className="grid grid-cols-3 gap-3">
                        <MultiPick
                          label="Organizations"
                          options={lookups.organizations.map((o) => ({ id: o.id, label: o.name }))}
                          selected={detail.visibility.organizationIds ?? []}
                          onChange={(organizationIds) =>
                            setDetail({
                              ...detail,
                              visibility: { ...(detail.visibility ?? {}), organizationIds },
                            })
                          }
                        />
                        <MultiPick
                          label="Campaigns"
                          options={lookups.campaigns.map((c) => ({ id: c.id, label: c.name }))}
                          selected={detail.visibility.campaignIds ?? []}
                          onChange={(campaignIds) =>
                            setDetail({
                              ...detail,
                              visibility: { ...(detail.visibility ?? {}), campaignIds },
                            })
                          }
                        />
                        <MultiPick
                          label="Countries"
                          options={lookups.countries.map((c) => ({ id: c, label: c }))}
                          selected={detail.visibility.countries ?? []}
                          onChange={(countries) =>
                            setDetail({
                              ...detail,
                              visibility: { ...(detail.visibility ?? {}), countries },
                            })
                          }
                        />
                      </div>
                    ) : null}
                    <div className="grid grid-cols-2 gap-4">
                      {grouped(detail.catalog ?? []).map(([area, items]) => (
                        <div key={area} className="rounded-md border p-3">
                          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{area}</p>
                          <div className="space-y-1.5">
                            {items.map((item) => {
                              const fromRole = detail.rolePermissions?.includes(item.key);
                              const override = (detail.overrides ?? []).find((o) => o.key === item.key);
                              const on = override ? override.effect === "ALLOW" : fromRole;
                              return (
                                <label key={item.key} className="flex items-center justify-between gap-3 text-sm">
                                  <span className="min-w-0">
                                    {item.label}{" "}
                                    <span className="text-xs text-muted-foreground">
                                      {override ? "Changed for this user" : "From role"}
                                    </span>
                                  </span>
                                  <input
                                    type="checkbox"
                                    checked={Boolean(on)}
                                    onChange={(e) => {
                                      const next = (detail.overrides ?? []).filter((o) => o.key !== item.key);
                                      if (e.target.checked !== fromRole) {
                                        next.push({
                                          key: item.key,
                                          effect: e.target.checked ? "ALLOW" : "DENY",
                                          reason: "Changed for this user",
                                        });
                                      }
                                      setDetail({ ...detail, overrides: next });
                                    }}
                                  />
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-4">
                    {viewAs ? (
                      <div className="rounded-md border p-3 text-sm">
                        <p className="font-medium">View access as this user</p>
                        <p className="mt-1 text-muted-foreground">Can see {viewAs.visibleCount} prospects.</p>
                        <ul className="mt-2 max-h-[420px] space-y-1 overflow-auto text-xs">
                          {(viewAs.reasons ?? []).map((row) => (
                            <li key={row.key} className={row.allowed ? "text-foreground" : "text-muted-foreground"}>
                              {row.allowed ? "Can" : "Cannot"} {row.key} — {row.why}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <div className="rounded-md border p-3 text-sm">
                      <p className="font-medium">Access history</p>
                      <ul className="mt-2 max-h-56 space-y-2 overflow-auto text-xs text-muted-foreground">
                        {history.length === 0 ? <li>No access changes yet.</li> : null}
                        {history.map((row) => (
                          <li key={row.id}>
                            <span className="text-foreground">{row.action}</span>
                            {" "}by {row.user?.name} · {new Date(row.createdAt).toLocaleString()}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === "roles" ? (
        <div className="grid grid-cols-[minmax(280px,340px)_minmax(0,1fr)] gap-4">
          <div className="space-y-3">
            {roles.map((role) => (
              <Card key={role.id} className={editingRoleId === role.id ? "border-primary/40" : undefined}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base">{role.name}</CardTitle>
                    {role.isLocked ? <Badge variant="outline">Locked</Badge> : null}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-muted-foreground">{role.description}</p>
                  <p>{role.userCount} user(s) · {role.permissions.length} permissions</p>
                  {role.isLocked ? null : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingRoleId(role.id);
                          setRoleDraft(role.permissions);
                          setCloneRoleId(null);
                          setDeleteRoleId(null);
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setCloneRoleId(role.id);
                          setCloneName(`${role.name} copy`);
                          setDeleteRoleId(null);
                        }}
                      >
                        Clone
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setDeleteRoleId(role.id);
                          setMoveToRoleId(roles.find((r) => r.id !== role.id)?.id ?? "");
                          setCloneRoleId(null);
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                  {cloneRoleId === role.id ? (
                    <div className="flex gap-2">
                      <Input value={cloneName} onChange={(e) => setCloneName(e.target.value)} />
                      <Button
                        size="sm"
                        onClick={async () => {
                          if (!cloneName.trim()) return;
                          const res = await fetch("/api/admin/access/roles", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "clone", roleId: role.id, name: cloneName.trim() }),
                          });
                          if (!res.ok) {
                            toast.error("Could not clone role");
                            return;
                          }
                          setCloneRoleId(null);
                          await reload();
                        }}
                      >
                        Clone
                      </Button>
                    </div>
                  ) : null}
                  {deleteRoleId === role.id ? (
                    <div className="space-y-2">
                      <select
                        className={cn(selectClass, "w-full")}
                        value={moveToRoleId}
                        onChange={(e) => setMoveToRoleId(e.target.value)}
                      >
                        {roles
                          .filter((r) => r.id !== role.id)
                          .map((r) => (
                            <option key={r.id} value={r.id}>Move users to {r.name}</option>
                          ))}
                      </select>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={async () => {
                            if (!moveToRoleId) {
                              toast.error("Choose a role to move users to");
                              return;
                            }
                            const res = await fetch("/api/admin/access/roles", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                action: "delete",
                                roleId: role.id,
                                moveToRoleId,
                              }),
                            });
                            const data = await res.json();
                            if (!res.ok) {
                              toast.error(data.error ?? "Could not delete role");
                              return;
                            }
                            setDeleteRoleId(null);
                            if (editingRoleId === role.id) setEditingRoleId(null);
                            await reload();
                          }}
                        >
                          Delete role
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setDeleteRoleId(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardHeader>
              <CardTitle>
                {editingRoleId
                  ? `Edit ${roles.find((r) => r.id === editingRoleId)?.name}`
                  : "Role permissions"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {editingRoleId ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    This change affects {roles.find((r) => r.id === editingRoleId)?.userCount ?? 0} user(s).
                  </p>
                  <RoleSwitches
                    catalog={catalog}
                    selected={roleDraft}
                    onChange={setRoleDraft}
                  />
                  <div className="flex gap-2">
                    <Button onClick={() => void saveRole()}>Save role</Button>
                    <Button variant="outline" onClick={() => setEditingRoleId(null)}>Cancel</Button>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Select a role on the left to review or change its permissions.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "teams" ? (
        <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Teams</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Team</th>
                      <th className="px-3 py-2.5 font-medium">Lead</th>
                      <th className="px-3 py-2.5 font-medium">Members</th>
                      <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {teams.map((team) => (
                      <tr key={team.id} className={editingTeam?.id === team.id ? "bg-muted/40" : "hover:bg-muted/20"}>
                        <td className="px-3 py-2.5 font-medium">{team.name}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">{team.lead?.name ?? "None"}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {team.members.map((m) => m.user.name).join(", ") || "No members"}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Button size="sm" variant="outline" onClick={() => setEditingTeam(team)}>
                            Edit
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {teams.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">
                          No teams yet.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{editingTeam ? `Edit ${editingTeam.name}` : "Create team"}</CardTitle>
            </CardHeader>
            <CardContent>
              {editingTeam ? (
                <TeamEditor
                  team={editingTeam}
                  users={lookups.users}
                  onCancel={() => setEditingTeam(null)}
                  onSaved={() => {
                    setEditingTeam(null);
                    void reload();
                  }}
                />
              ) : (
                <TeamCreate users={lookups.users} onSaved={() => void reload()} />
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function RoleSwitches({
  catalog,
  selected,
  onChange,
}: {
  catalog: CatalogItem[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-4">
      {grouped(catalog).map(([area, items]) => (
        <div key={area} className="rounded-md border p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{area}</p>
          <div className="space-y-1.5">
            {items.map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-3 text-sm">
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={selected.includes(item.key)}
                  onChange={(e) => {
                    onChange(
                      e.target.checked
                        ? [...selected, item.key]
                        : selected.filter((key) => key !== item.key),
                    );
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function MultiPick({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: { id: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <label className="block text-sm">
      {label}
      <select
        multiple
        className="mt-1 h-32 w-full rounded-md border border-input bg-background px-2 text-sm"
        value={selected}
        onChange={(e) =>
          onChange([...e.target.selectedOptions].map((option) => option.value))
        }
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

function TeamCreate({
  users,
  onSaved,
}: {
  users: { id: string; name: string }[];
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [leadUserId, setLeadUserId] = useState("");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  return (
    <div className="space-y-3">
      <label className="block text-sm">
        Team name
        <Input className="mt-1" placeholder="Team name" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="block text-sm">
        Lead
        <select
          className={cn(selectClass, "mt-1 w-full")}
          value={leadUserId}
          onChange={(e) => setLeadUserId(e.target.value)}
        >
          <option value="">No lead</option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>{user.name}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Members
        <select
          multiple
          className="mt-1 h-40 w-full rounded-md border border-input bg-background px-2 text-sm"
          value={memberIds}
          onChange={(e) => setMemberIds([...e.target.selectedOptions].map((o) => o.value))}
        >
          {users.map((user) => (
            <option key={user.id} value={user.id}>{user.name}</option>
          ))}
        </select>
      </label>
      <Button
        onClick={async () => {
          const res = await fetch("/api/admin/access/teams", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name,
              leadUserId: leadUserId || null,
              memberIds,
            }),
          });
          if (!res.ok) {
            toast.error("Could not create team");
            return;
          }
          setName("");
          setLeadUserId("");
          setMemberIds([]);
          onSaved();
        }}
      >
        Create team
      </Button>
    </div>
  );
}

function TeamEditor({
  team,
  users,
  onSaved,
  onCancel,
}: {
  team: TeamRow;
  users: { id: string; name: string }[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(team.name);
  const [leadUserId, setLeadUserId] = useState(team.leadUserId ?? "");
  const [memberIds, setMemberIds] = useState(team.members.map((m) => m.user.id));
  return (
    <div className="space-y-3">
      <label className="block text-sm">
        Team name
        <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="block text-sm">
        Lead
        <select
          className={cn(selectClass, "mt-1 w-full")}
          value={leadUserId}
          onChange={(e) => setLeadUserId(e.target.value)}
        >
          <option value="">No lead</option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>{user.name}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Members
        <select
          multiple
          className="mt-1 h-40 w-full rounded-md border border-input bg-background px-2 text-sm"
          value={memberIds}
          onChange={(e) => setMemberIds([...e.target.selectedOptions].map((o) => o.value))}
        >
          {users.map((user) => (
            <option key={user.id} value={user.id}>{user.name}</option>
          ))}
        </select>
      </label>
      <div className="flex gap-2">
        <Button
          onClick={async () => {
            const res = await fetch("/api/admin/access/teams", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                id: team.id,
                name,
                leadUserId: leadUserId || null,
                memberIds,
              }),
            });
            if (!res.ok) {
              toast.error("Could not save team");
              return;
            }
            onSaved();
          }}
        >
          Save team
        </Button>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
