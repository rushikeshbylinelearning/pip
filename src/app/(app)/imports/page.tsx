import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Imports") };
import { listImports } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import Link from "next/link";
import { ExportHistorySection } from "@/components/imports/export-history-section";
import { BounceImportCard } from "@/components/imports/bounce-import-card";

export default async function ImportsPage() {
  await requirePermission(PERMISSIONS.IMPORTS_VIEW);
  const imports = await listImports();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Imports"
        description="Upload and stage prospect data from spreadsheets."
        actions={
          <Button asChild>
            <Link href="/imports/new">New import</Link>
          </Button>
        }
      />
      <ImportsTable imports={imports.map(serializeImport)} />
      <BounceImportCard />
      <ExportHistorySection />
    </div>
  );
}

function ImportsTable({
  imports,
}: {
  imports: ReturnType<typeof serializeImport>[];
}) {
  if (imports.length === 0) {
    return (
      <p className="text-table text-muted-foreground">
        No imports yet. Upload CSV or Excel files to add prospects.
      </p>
    );
  }

  return (
    <Card className="overflow-hidden">
      <table className="w-full text-left text-table">
        <thead className="bg-muted/50 text-caption uppercase">
          <tr>
            <th className="px-3 py-2">Name</th>
            <th className="px-3 py-2">Files</th>
            <th className="px-3 py-2">Rows</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Progress</th>
            <th className="px-3 py-2">Created</th>
          </tr>
        </thead>
        <tbody>
          {imports.map((imp) => (
            <tr key={imp.id} className="border-t border-border">
              <td className="px-3 py-2">
                <Link
                  href={`/imports/${imp.id}`}
                  className="font-medium text-primary hover:underline"
                >
                  {imp.name}
                </Link>
                <p className="text-caption">{imp.createdBy.name}</p>
              </td>
              <td className="px-3 py-2">{imp.files.length}</td>
              <td className="px-3 py-2">{imp.totalRows.toLocaleString()}</td>
              <td className="px-3 py-2">
                <StatusPill status={imp.status} />
              </td>
              <td className="px-3 py-2 w-48">
                <ProgressBar percent={imp.progressPercent} />
              </td>
              <td className="px-3 py-2 text-caption">
                {new Date(imp.createdAt).toLocaleString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function StatusPill({ status }: { status: string }) {
  const tone =
    status === "COMPLETED"
      ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
      : status === "FAILED"
        ? "bg-red-500/10 text-red-800 dark:text-red-300"
        : status === "ANALYZING" || status === "IMPORTING"
          ? "bg-amber-500/10 text-amber-900 dark:text-amber-300"
          : "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300";
  return (
    <span className={`rounded-md px-2 py-0.5 text-caption font-medium ${tone}`}>
      {status}
    </span>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div
        className="h-full bg-primary"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}