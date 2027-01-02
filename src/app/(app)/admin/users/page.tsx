import { UsersAccessPanel } from "@/components/admin/users-access-panel";
import { FormPageShell } from "@/components/form-page-shell";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: pageTitle("Users & access"),
};

export default async function AdminUsersPage() {
  const session = await requirePermission(PERMISSIONS.USERS_MANAGE);
  return (
    <FormPageShell className="max-w-[1440px]">
      <UsersAccessPanel currentUserId={session.id} />
    </FormPageShell>
  );
}
