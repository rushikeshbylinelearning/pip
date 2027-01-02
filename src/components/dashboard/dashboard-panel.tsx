"use client";

import { Avatar } from "@/components/avatar";
import { ImportStatusBadge } from "@/components/import-status-badge";
import { PageHeader } from "@/components/page-header";
import { ProgressPanel } from "@/components/progress-panel";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/error-state";
import { EMAIL_STATUS_TONE } from "@/components/ui/status";
import {
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatDate,
} from "@/lib/format";
import { timeGreeting } from "@/lib/greeting";
import type { DashboardStats } from "@/modules/dashboard/stats";
import type { ProspectEmailStatus } from "@prisma/client";
import {
  Building2,
  Copy,
  MailCheck,
  MailX,
  Upload,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

const BAR_ORDER: { key: string; status?: ProspectEmailStatus; label: string }[] = [
  { key: "CONFIRMED", status: "CONFIRMED", label: "Confirmed" },
  { key: "VALID", status: "VALID", label: "Valid" },
  { key: "LIKELY", status: "LIKELY", label: "Likely" },
  { key: "UNVERIFIED", status: "UNVERIFIED", label: "Unverified" },
  { key: "UNKNOWN", status: "UNKNOWN", label: "Unknown" },
  { key: "ACCEPT_ALL", status: "ACCEPT_ALL", label: "Accept-all" },
  { key: "WEBMAIL", status: "WEBMAIL", label: "Webmail" },
  { key: "ROLE", status: "ROLE", label: "Role" },
  { key: "DISPOSABLE", status: "DISPOSABLE", label: "Disposable" },
  { key: "INVALID_BOUNCED", label: "Invalid / bounced" },
];

const TONE_HEX: Record<string, string> = {
  emerald: "#10b981",
  blue: "#3b82f6",
  zinc: "#a1a1aa",
  amber: "#f59e0b",
  red: "#ef4444",
};

const PATTERN_ROWS: {
  key: keyof DashboardStats["orgPatternStatus"];
  label: string;
  tone: string;
}[] = [
  { key: "ACTIVE", label: "Active", tone: "emerald" },
  { key: "WEAK", label: "Weak", tone: "amber" },
  { key: "STALE", label: "Stale", tone: "zinc" },
  { key: "CONFLICTED", label: "Conflicted", tone: "red" },
  { key: "noData", label: "No data", tone: "zinc" },
];

export function DashboardPanel({
  userName,
  canImport,
  canViewImports,
}: {
  userName: string;
  canImport?: boolean;
  canViewImports?: boolean;
}) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setError(false);
    void fetch("/api/dashboard")
      .then((r) => {
        if (!r.ok) throw new Error("fail");
        return r.json();
      })
      .then((d: { stats: DashboardStats }) => setStats(d.stats))
      .catch(() => setError(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loading = !stats && !error;

  const emailTotal = useMemo(() => {
    if (!stats) return 0;
    const e = stats.emailsByStatus;
    return (
      (e.CONFIRMED ?? 0) +
      (e.VALID ?? 0) +
      (e.LIKELY ?? 0) +
      (e.UNVERIFIED ?? 0) +
      (e.UNKNOWN ?? 0) +
      (e.ACCEPT_ALL ?? 0) +
      (e.WEBMAIL ?? 0) +
      (e.ROLE ?? 0) +
      (e.DISPOSABLE ?? 0) +
      (e.INVALID_BOUNCED ?? 0)
    );
  }, [stats]);

  const verifiedPct =
    stats && emailTotal > 0
      ? formatPercent(((stats.emailsByStatus.SAFE_TO_SEND ?? 0) / emailTotal) * 100)
      : undefined;

  const barSegments = useMemo(() => {
    if (!stats || !emailTotal) return [];
    return BAR_ORDER.map((row) => {
      const count =
        row.key === "INVALID_BOUNCED"
          ? (stats.emailsByStatus.INVALID_BOUNCED ?? 0)
          : (stats.emailsByStatus[row.key] ?? 0);
      const tone = row.status ? EMAIL_STATUS_TONE[row.status] : "red";
      return { ...row, count, pct: (count / emailTotal) * 100, tone };
    }).filter((s) => s.count > 0);
  }, [stats, emailTotal]);

  const patternTotal = useMemo(() => {
    if (!stats?.orgPatternStatus) return 0;
    return PATTERN_ROWS.reduce((sum, row) => sum + stats.orgPatternStatus[row.key], 0);
  }, [stats]);

  if (error) {
    return <ErrorState title="Could not load dashboard" onRetry={load} />;
  }

  const firstName = userName.split(/\s+/)[0] ?? userName;
  const withoutEmailPct =
    stats && stats.prospectsTotal > 0
      ? formatPercent((stats.prospectsWithoutEmail / stats.prospectsTotal) * 100)
      : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${timeGreeting()}, ${firstName}`}
        description={formatDate(new Date())}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/prospects">View prospects</Link>
            </Button>
            {canImport ? (
              <Button asChild>
                <Link href="/imports/new">
                  <Upload />
                  New import
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Total prospects"
          value={formatNumber(stats?.prospectsTotal)}
          subText={stats && !stats.prospectsExact ? "Approximate" : undefined}
          icon={Users}
          loading={loading}
          href="/prospects"
        />
        <StatCard
          label="Organizations"
          value={formatNumber(stats?.organizationsTotal)}
          subText={stats && !stats.organizationsExact ? "Approximate" : undefined}
          icon={Building2}
          loading={loading}
          href="/organizations"
        />
        <StatCard
          label="Safe to send"
          value={formatNumber(stats?.emailsByStatus.SAFE_TO_SEND)}
          subText={
            verifiedPct
              ? `${verifiedPct} of ${formatNumber(emailTotal)} emails`
              : "Valid + confirmed"
          }
          icon={MailCheck}
          loading={loading}
          href="/email-intelligence"
        />
        <StatCard
          label="Missing email"
          value={formatNumber(stats?.prospectsWithoutEmail)}
          subText={withoutEmailPct ? `${withoutEmailPct} of prospects` : "No address on file"}
          icon={MailX}
          loading={loading}
          href="/prospects"
        />
        <StatCard
          label="Open duplicates"
          value={formatNumber(stats?.openDuplicates)}
          subText={
            stats
              ? stats.openDuplicates > 0
                ? "Needs review"
                : "All clear"
              : undefined
          }
          icon={Copy}
          loading={loading}
          href="/duplicates"
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 px-4 py-3">
          <CardTitle className="text-section-title">Org email patterns</CardTitle>
          <Link
            href="/organizations"
            className="text-caption font-medium text-muted-foreground hover:text-foreground"
          >
            View organizations
          </Link>
        </CardHeader>
        <CardContent className="space-y-3 px-4 pb-4">
          {loading ? (
            <div className="h-2 animate-pulse rounded-full bg-muted" />
          ) : stats?.orgPatternStatus && patternTotal > 0 ? (
            <>
              <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                {PATTERN_ROWS.map((row) => {
                  const count = stats.orgPatternStatus[row.key];
                  if (!count) return null;
                  return (
                    <div
                      key={row.key}
                      title={`${row.label}: ${formatNumber(count)}`}
                      style={{
                        width: `${(count / patternTotal) * 100}%`,
                        backgroundColor: TONE_HEX[row.tone] ?? TONE_HEX.zinc,
                        opacity: row.key === "noData" ? 0.35 : 1,
                      }}
                    />
                  );
                })}
              </div>
              <div className="grid gap-2 sm:grid-cols-5">
                {PATTERN_ROWS.map((row) => (
                  <div key={row.key} className="min-w-0">
                    <p className="flex items-center gap-1.5 text-caption">
                      <span
                        className="size-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: TONE_HEX[row.tone] ?? TONE_HEX.zinc,
                          opacity: row.key === "noData" ? 0.45 : 1,
                        }}
                        aria-hidden
                      />
                      {row.label}
                    </p>
                    <p className="font-tabular text-base font-semibold">
                      {formatNumber(stats.orgPatternStatus[row.key])}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-table text-muted-foreground">No organization pattern data yet.</p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 px-4 py-3">
              <CardTitle className="text-section-title">Email status</CardTitle>
              <span className="font-tabular text-caption">
                {loading ? "" : `${formatNumber(emailTotal)} emails`}
              </span>
            </CardHeader>
            <CardContent className="space-y-4 px-4 pb-4">
              {loading ? (
                <div className="h-2 animate-pulse rounded-full bg-muted" />
              ) : barSegments.length ? (
                <>
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
                    {barSegments.map((s) => (
                      <div
                        key={s.key}
                        title={`${s.label}: ${formatNumber(s.count)}`}
                        style={{
                          width: `${s.pct}%`,
                          backgroundColor: TONE_HEX[s.tone] ?? TONE_HEX.zinc,
                        }}
                      />
                    ))}
                  </div>
                  <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    {barSegments.map((s) => (
                      <li key={s.key} className="flex items-center justify-between gap-3 text-table">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: TONE_HEX[s.tone] ?? TONE_HEX.zinc }}
                            aria-hidden
                          />
                          <span className="truncate">{s.label}</span>
                        </span>
                        <span className="shrink-0 font-tabular text-caption">
                          <span className="font-medium text-foreground">{formatNumber(s.count)}</span>
                          {" · "}
                          {formatShare(s.pct)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-table text-muted-foreground">No email data yet.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 py-3">
              <CardTitle className="text-section-title">Team activity</CardTitle>
              <p className="text-caption">Last 7 days</p>
            </CardHeader>
            <CardContent className="overflow-x-auto px-4 pb-4">
              {loading ? (
                <SkeletonRows />
              ) : stats!.activityByUser.length ? (
                <table className="w-full text-table">
                  <thead>
                    <tr className="border-b border-border text-caption text-muted-foreground">
                      <th className="py-2 text-left font-medium">Member</th>
                      <th className="py-2 text-right font-medium">Activities</th>
                      <th className="py-2 text-right font-medium">Assigned</th>
                      <th className="py-2 text-right font-medium">Assigned this week</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats!.activityByUser.map((a) => (
                      <tr key={a.userId} className="border-b border-border last:border-0">
                        <td className="py-2.5">
                          <span className="inline-flex items-center gap-2">
                            <Avatar name={a.userName} size="sm" />
                            {a.userName}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-tabular font-medium">
                          {formatNumber(a.count)}
                        </td>
                        <td className="py-2.5 text-right font-tabular">
                          {formatNumber(a.currentlyAssigned)}
                        </td>
                        <td className="py-2.5 text-right font-tabular">
                          {formatNumber(a.assignedThisWeek)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="py-2 text-table text-muted-foreground">
                  No team activity in the last 7 days.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 px-4 py-3">
              <CardTitle className="text-section-title">Recent imports</CardTitle>
              {canViewImports ? (
                <Link
                  href="/imports"
                  className="text-caption font-medium text-muted-foreground hover:text-foreground"
                >
                  View all
                </Link>
              ) : null}
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {loading ? (
                <SkeletonRows />
              ) : stats!.recentImports.length ? (
                <ul className="divide-y divide-border">
                  {stats!.recentImports.map((i) => {
                    const pct =
                      i.totalRows > 0
                        ? Math.min(100, Math.round((i.processedRows / i.totalRows) * 100))
                        : 0;
                    const inProgress = !["COMPLETED", "FAILED", "CANCELLED"].includes(i.status);
                    return (
                      <li key={i.id} className="py-3 first:pt-0 last:pb-0">
                        <Link
                          href={`/imports/${i.id}`}
                          className="block truncate font-medium text-foreground hover:text-primary"
                          title={i.name}
                        >
                          {i.name}
                        </Link>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <ImportStatusBadge status={i.status} />
                          <span className="font-tabular text-caption">
                            {formatNumber(i.processedRows)} / {formatNumber(i.totalRows)}
                          </span>
                          <span className="text-caption">{formatRelativeTime(i.createdAt)}</span>
                        </div>
                        {inProgress && i.totalRows > 0 ? (
                          <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-table text-muted-foreground">
                  No imports yet.
                  {canImport ? (
                    <>
                      {" "}
                      <Link href="/imports/new" className="font-medium text-primary hover:underline">
                        Start one
                      </Link>
                      .
                    </>
                  ) : null}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 py-3">
              <CardTitle className="text-section-title">Running jobs</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4 pb-4">
              {loading ? (
                <SkeletonRows />
              ) : stats!.runningJobs.length ? (
                stats!.runningJobs.map((j) => (
                  <ProgressPanel
                    key={j.id}
                    label={jobLabel(j.type)}
                    processed={j.processed}
                    total={j.total}
                    status={j.status}
                  />
                ))
              ) : (
                <p className="text-table text-muted-foreground">Nothing running right now.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function formatShare(pct: number): string {
  if ((pct > 0 && pct < 1) || (pct > 99 && pct < 100)) return formatPercent(pct, 1);
  return formatPercent(pct);
}

function jobLabel(type: string): string {
  return type
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function SkeletonRows() {
  return (
    <div className="space-y-2">
      {[1, 2, 3].map((i) => (
        <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />
      ))}
    </div>
  );
}
