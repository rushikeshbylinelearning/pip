import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import DuplicateReviewClient from "./review-client";

export default async function DuplicateReviewPage() {
  await requirePermission(PERMISSIONS.DUPLICATES_REVIEW);
  return <DuplicateReviewClient />;
}
