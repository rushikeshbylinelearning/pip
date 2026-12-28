"use client";

import { Avatar } from "@/components/avatar";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { UserRole } from "@prisma/client";
import { Loader2, MoreHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

export type AdminUserRow = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  canExport: boolean;
  createdAt: string;
};

type Props = {
  users: AdminUserRow[];
  currentUserId: string;
};

export function AdminUsersPanel({ users, currentUserId }: Props) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("SALES");
  const [busy, setBusy] = useState(false);
  const [actionUserId, setActionUserId] = useState<string | null>(null);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name, password, role }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Create failed");
        return;
      }
      setEmail("");
      setName("");
      setPassword("");
      setRole("SALES");
      toast.success("User created.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function onToggleExport(userId: string, canExport: boolean) {
    setActionUserId(userId);
    try {
      const res = await fetch(`/api/admin/users/${userId}/export`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ canExport }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Update failed");
        return;
      }
      toast.success(canExport ? "Export enabled." : "Export disabled.");
      router.refresh();
    } finally {
      setActionUserId(null);
    }
  }

  async function onDeactivate(userId: string) {
    setActionUserId(userId);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, { method: "PATCH" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Deactivate failed");
        return;
      }
      toast.success("User deactivated.");
      router.refresh();
    } finally {
      setActionUserId(null);
    }
  }

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title="Users"
        description="Manage workspace members and roles."
        breadcrumbs={[{ label: "Admin" }, { label: "Users" }]}
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-section-title">Create user</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={onCreate}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <Input
              type="email"
              placeholder="Email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              type="text"
              placeholder="Name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              type="password"
              placeholder="Password (min 8)"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="flex h-9 w-full rounded-lg border border-input bg-transparent px-3 text-table focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="SALES">SALES</option>
              <option value="ADMIN">ADMIN</option>
            </select>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Create
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <table className="w-full min-w-[720px] text-left text-table">
          <thead className="border-b border-border bg-muted/50 text-caption uppercase">
            <tr>
              <th className="px-4 py-2.5 font-medium">Member</th>
              <th className="px-4 py-2.5 font-medium">Role</th>
              <th className="px-4 py-2.5 font-medium">Export</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Last login</th>
              <th className="px-4 py-2.5 font-medium" />
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <Avatar name={user.name} size="sm" />
                    <div>
                      <p className="font-medium">{user.name}</p>
                      <p className="text-caption text-muted-foreground">{user.email}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <RoleBadge role={user.role} />
                </td>
                <td className="px-4 py-2.5">
                  {user.role === "ADMIN" ? (
                    <span className="text-caption text-muted-foreground">Always</span>
                  ) : (
                    <label className="inline-flex items-center gap-2 text-caption">
                      <input
                        type="checkbox"
                        checked={user.canExport}
                        disabled={actionUserId === user.id}
                        onChange={(e) =>
                          void onToggleExport(user.id, e.target.checked)
                        }
                      />
                      Allowed
                    </label>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  {user.active ? (
                    <span className="text-emerald-600 dark:text-emerald-400">Active</span>
                  ) : (
                    <span className="text-muted-foreground">Inactive</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">—</td>
                <td className="px-4 py-2.5 text-right">
                  {user.active && user.id !== currentUserId ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label="Row actions"
                        >
                          {actionUserId === user.id ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <MoreHorizontal className="size-4" />
                          )}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => void onDeactivate(user.id)}
                        >
                          Deactivate
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function RoleBadge({ role }: { role: UserRole }) {
  const tone =
    role === "ADMIN"
      ? "bg-indigo-500/10 text-indigo-800 dark:text-indigo-300"
      : "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300";
  return (
    <span className={cn("rounded-md px-2 py-0.5 text-caption font-medium", tone)}>{role}</span>
  );
}