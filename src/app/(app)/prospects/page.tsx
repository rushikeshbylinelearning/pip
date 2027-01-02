import { ProspectsGrid } from "@/components/prospects/prospects-grid";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = { title: pageTitle("Prospects") };

type PageProps = {
  searchParams: Promise<{ importId?: string; p?: string }>;
};

export default async function ProspectsPage({ searchParams }: PageProps) {
  const user = await requirePermission(PERMISSIONS.PROSPECTS_VIEW);
  const sp = await searchParams;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Suspense fallback={<div className="text-table text-muted-foreground">Loading…</div>}>
        <ProspectsGrid
          initialImportId={sp.importId}
          initialProspectId={sp.p}
          currentUserId={user.id}
        />
      </Suspense>
    </div>
  );
}