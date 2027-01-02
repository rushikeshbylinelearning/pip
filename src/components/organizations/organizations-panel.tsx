"use client";

import { DataToolbar } from "@/components/data-toolbar";
import { ErrorState } from "@/components/error-state";
import { EmptyState } from "@/components/empty-state";
import { OrgFavicon } from "@/components/org-favicon";
import { PageHeader } from "@/components/page-header";
import { ProgressPanel } from "@/components/progress-panel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatNumber, formatPercent } from "@/lib/format";
import { Building2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type OrgRow = {
  id: string;
  name: string;
  domain: string | null;
  groupName?: string | null;
  type?: string;
  prospectCount: number;
  emailsKnown: number;
  topPattern: string | null;
  confidence: number | null;
  sampleSize: number | null;
  lowEvidence: boolean;
  hasCatchAll?: boolean;
};

type JobProgress = {
  id: string;
  status: string;
  total: number;
  processed: number;
  errors: number;
};

const PAGE_SIZES = [50, 100, 200] as const;

export function OrganizationsPanel({ isAdmin }: { isAdmin: boolean }) {
  const [q, setQ] = useState("");
  const [catchAll, setCatchAll] = useState(false);
  const [importId, setImportId] = useState("");
  const [orgImports, setOrgImports] = useState<
    { id: string; name: string | null; createdAt: string }[]
  >([]);
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [total, setTotal] = useState(0);
  const [job, setJob] = useState<JobProgress | null>(null);
  const [debouncedQ, setDebouncedQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [recomputing, setRecomputing] = useState(false);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(50);
  const filterKey = `${debouncedQ}\0${catchAll}\0${importId}\0${pageSize}`;
  const [pageState, setPageState] = useState({ filterKey, page: 1 });
  const page = pageState.filterKey === filterKey ? pageState.page : 1;
  if (pageState.filterKey !== filterKey) {
    setPageState({ filterKey, page: 1 });
  }

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(false);
    const search = new URLSearchParams();
    if (debouncedQ) search.set("q", debouncedQ);
    if (catchAll) search.set("catchAll", "true");
    if (importId) search.set("importId", importId);
    search.set("skip", String((page - 1) * pageSize));
    search.set("take", String(pageSize));
    try {
      const gridRes = await fetch(`/api/organizations/grid?${search}`);
      if (!gridRes.ok) throw new Error("fail");
      const data = (await gridRes.json()) as {
        organizations: OrgRow[];
        total: number;
      };
      setOrgs(data.organizations);
      setTotal(data.total);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, catchAll, importId, page, pageSize]);

  useEffect(() => {
    if (!isAdmin) return;
    void fetch("/api/imports?type=ORGANIZATIONS")
      .then((r) => r.json())
      .then(
        (d: {
          imports?: { id: string; name: string | null; createdAt: string; status: string }[];
        }) => {
          setOrgImports(
            (d.imports ?? []).filter((i) => i.status === "COMPLETED").slice(0, 50),
          );
        },
      )
      .catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!job || job.status === "COMPLETED" || job.status === "FAILED") return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/jobs/${job.id}`);
      if (!res.ok) return;
      const data = (await res.json()) as { job: JobProgress };
      setJob(data.job);
      if (data.job.status === "COMPLETED" || data.job.status === "FAILED") {
        void refresh();
      }
    }, 2000);
    return () => clearInterval(t);
  }, [job, refresh]);

  async function recomputeAll() {
    setRecomputing(true);
    const res = await fetch("/api/organizations/patterns/recompute-all", {
      method: "POST",
    });
    setRecomputing(false);
    if (!res.ok) return;
    const data = (await res.json()) as { jobId: string };
    setJob({
      id: data.jobId,
      status: "PENDING",
      total: 0,
      processed: 0,
      errors: 0,
    });
  }

  if (error) {
    return <ErrorState title="Could not load organizations" onRetry={() => void refresh()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organizations"
        description={`${formatNumber(total)} companies`}
        actions={
          isAdmin ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" asChild>
                <Link href="/imports/new?type=ORGANIZATIONS">Import</Link>
              </Button>
              <Button type="button" onClick={() => void recomputeAll()} disabled={recomputing}>
                {recomputing ? <Loader2 className="size-4 animate-spin" /> : null}
                Recompute all patterns
              </Button>
            </div>
          ) : undefined
        }
      />

      {job ? (
        <ProgressPanel
          label="Recomputing patterns"
          processed={job.processed}
          total={job.total}
          status={job.status}
        />
      ) : null}

      <DataToolbar
        searchValue={q}
        onSearchChange={setQ}
        searchPlaceholder="Search organizations…"
        filters={
          <>
            {isAdmin ? (
              <select
                className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                value={importId}
                onChange={(e) => setImportId(e.target.value)}
              >
                <option value="">Imported in…</option>
                {orgImports.map((imp) => (
                  <option key={imp.id} value={imp.id}>
                    {imp.name ?? imp.id.slice(0, 8)} ·{" "}
                    {new Date(imp.createdAt).toLocaleDateString()}
                  </option>
                ))}
              </select>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={catchAll ? "default" : "outline"}
              onClick={() => setCatchAll((v) => !v)}
            >
              Catch-all domains
            </Button>
            <select
              className="h-8 rounded-md border border-input bg-background px-2 text-sm"
              value={pageSize}
              onChange={(e) =>
                setPageSize(Number(e.target.value) as (typeof PAGE_SIZES)[number])
              }
              aria-label="Organizations per page"
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size} per page
                </option>
              ))}
            </select>
          </>
        }
      />

      {!loading && !orgs.length ? (
        <EmptyState
          icon={Building2}
          title="No organizations found"
          description={q ? "Try a different search term." : "Import prospects to create organizations."}
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-table">
            <thead className="border-b border-border bg-muted/50 text-caption text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">Organization</th>
                <th className="px-4 py-2.5 text-left font-medium">Domain</th>
                <th className="px-4 py-2.5 text-left font-medium">Group</th>
                <th className="px-4 py-2.5 text-right font-medium">Prospects</th>
                <th className="px-4 py-2.5 text-left font-medium">Top pattern</th>
                <th className="px-4 py-2.5 text-left font-medium">Confidence</th>
                <th className="px-4 py-2.5 text-right font-medium">Sample</th>
              </tr>
            </thead>
            <tbody>
              {loading
                ? [1, 2, 3, 4, 5].map((i) => (
                    <tr key={i} className="border-b border-border">
                      <td colSpan={6} className="px-4 py-3">
                        <div className="h-5 animate-pulse rounded bg-muted" />
                      </td>
                    </tr>
                  ))
                : orgs.map((o) => (
                    <tr key={o.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-2.5">
                        <Link
                          href={`/organizations/${o.id}`}
                          className="inline-flex items-center gap-2 font-medium text-primary hover:underline"
                        >
                          <OrgFavicon domain={o.domain} name={o.name} />
                          {o.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-caption text-muted-foreground">
                        {o.domain ?? "—"}
                        {o.hasCatchAll ? (
                          <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-caption text-amber-900 dark:bg-amber-500/20 dark:text-amber-300">
                            Catch-all
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-caption text-muted-foreground">
                        {o.groupName ?? "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-tabular">
                        {formatNumber(o.prospectCount)}
                      </td>
                      <td className="px-4 py-2.5">
                        {o.topPattern ? (
                          <code className="rounded-md bg-muted px-1.5 py-0.5 text-caption">{o.topPattern}</code>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {o.confidence != null ? (
                          <div className="flex items-center gap-2">
                            <ConfidenceMeter value={o.confidence} />
                            <span className="font-tabular text-caption">
                              {formatPercent(o.confidence * 100, 0)}
                              {o.lowEvidence ? " · low" : ""}
                            </span>
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-tabular">{o.sampleSize ?? "—"}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </Card>
      )}

      {total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Showing {formatNumber((page - 1) * pageSize + 1)}–
            {formatNumber(Math.min(page * pageSize, total))} of {formatNumber(total)}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || page <= 1}
              onClick={() =>
                setPageState({ filterKey, page: Math.max(1, page - 1) })
              }
            >
              Previous
            </Button>
            <span className="text-sm text-muted-foreground">
              Page {formatNumber(page)} of {formatNumber(Math.max(1, Math.ceil(total / pageSize)))}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || page * pageSize >= total}
              onClick={() =>
                setPageState({
                  filterKey,
                  page: page + 1,
                })
              }
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ConfidenceMeter({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
      <div className="h-full bg-primary" style={{ width: `${Math.min(100, value * 100)}%` }} />
    </div>
  );
}