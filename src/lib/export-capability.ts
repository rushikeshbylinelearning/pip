import { can } from "@/lib/access";
import type { SessionUser } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";

export async function userCanExport(session: SessionUser): Promise<boolean> {
  return can(session, PERMISSIONS.PROSPECTS_EXPORT);
}
