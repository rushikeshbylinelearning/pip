import {
  AdminUsersPanel,
  type AdminUserRow,
} from "@/components/admin-users-panel";
import { requireAdmin } from "@/lib/auth";
import { pageTitle } from "@/lib/page-titles";
import { listUsers } from "@/modules/users/service";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Users") };

export default async function AdminUsersPage() {
  const session = await requireAdmin();
  const users = await listUsers();

  const rows: AdminUserRow[] = users.map((u) => ({
    ...u,
    createdAt: u.createdAt.toISOString(),
  }));

  return <AdminUsersPanel users={rows} currentUserId={session.id} />;
}