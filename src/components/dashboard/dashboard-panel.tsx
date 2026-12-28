"use client";

import { Avatar } from "@/components/avatar";
import { ImportStatusBadge } from "@/components/import-status-badge";
import { PageHeader } from "@/components/page-header";
import { ProgressPanel } from "@/components/progress-panel";
import { StatCard } from "@/components/stat-card";
import { EmailStatusBadge } from "@/components/email-status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/error-state";
import { EMAIL_STATUS_TONE } from "@/components/ui/status";
import { formatDate, formatNumber, formatPercent } from "@/lib/format";
import { timeGreeting } from "@/lib/greeting";
import type { DashboardStats } from "@/modules/dashboard/stats";
import type { ProspectEmailStatus } from "@prisma/client";
import { Building2, MailCheck, UserMinus, Users } from "lucide-react";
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

export function DashboardPanel({ userName }: { userName: string }) {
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

  if (error) {
    return <ErrorState title="Could not load dashboard" onRetry={load} />;
  }

  const firstName = userName.split(/\s+/)[0] ?? userName;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${timeGreeting()}, ${firstName}`}
        description={formatDate(new Date())}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total prospects"
          value={formatNumber(stats?.prospectsTotal)}
          subText={stats ? (stats.prospectsExact ? "Exact" : "Estimated") : undefined}
          icon={Users}
          loading={loading}
        />
        <StatCard
          label="Organizations"
          value={formatNumber(stats?.organizationsTotal)}
          subText={stats ? (stats.organizationsExact ? "Exact" : "Estimated") : undefined}
          icon={Building2}
          loading={loading}
        />
        <StatCard
          label="Emails safe to send"
          value={formatNumber(stats?.emailsByStatus.SAFE_TO_SEND)}
          subText={verifiedPct ? `${verifiedPct} of all emails (valid + confirmed)` : undefined}
          icon={MailCheck}
          loading={loading}
        />
        <StatCard
          label="Prospects without email"
          value={formatNumber(stats?.prospectsWithoutEmail)}
          icon={UserMinus}
          loading={loading}
        />
        <StatCard
          label="Open duplicates"
          value={formatNumber(stats?.openDuplicates)}
          subText="Review in Data → Duplicates"
          icon={Users}
          loading={loading}
        />
      </div>

      {stats?.orgPatternStatus ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-section-title">Org pattern coverage</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-table sm:grid-cols-5">
            {(
              [
                ["ACTIVE", "Active"],
                ["WEAK", "Weak"],
                ["STALE", "Stale"],
                ["CONFLICTED", "Conflicted"],
                ["noData", "No data"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="rounded-md border px-3 py-2">
                <p className="text-caption text-muted-foreground">{label}</p>
                <p className="font-tabular text-lg font-semibold">
                  {formatNumber(stats.orgPatternStatus[key])}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-section-title">Email status</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {loading ? (
                <div className="h-4 animate-pulse rounded-full bg-muted" />
              ) : barSegments.length ? (
                <>
                  <div className="flex h-4 overflow-hidden rounded-full bg-muted">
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
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {barSegments.map((s) => (
                      <li key={s.key} className="flex items-center justify-between gap-2 text-table">
                        <span className="flex items-center gap-2">
                          {s.status ? (
                            <EmailStatusBadge status={s.status} />
                          ) : (
                            <span className="text-caption">Invalid / bounced</span>
                          )}
                        </span>
                        <span className="font-tabular font-medium">{formatNumber(s.count)}</span>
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
            <CardHeader className="pb-2">
              <CardTitle className="text-section-title">Team activity (7 days)</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {loading ? (
                <SkeletonRows />
              ) : (
                <table className="w-full text-table">
                  <thead>
                    <tr className="border-b border-border text-caption text-muted-foreground">
                      <th className="py-2 text-left font-medium">Member</th>
                      <th className="py-2 text-right font-medium">Activities</th>
                      <th className="py-2 text-right font-medium">Assigned now</th>
                      <th className="py-2 text-right font-medium">Assigned (7d)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats!.activityByUser.length ? (
                      stats!.activityByUser.map((a) => (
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
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="py-4 text-muted-foreground">
                          No activity in the last 7 days.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
              <p className="mt-2 text-caption text-muted-foreground">
                Per-activity-type breakdown is not available on the dashboard API; totals only.
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-section-title">Recent imports</CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <SkeletonRows />
              ) : (
                <ul className="space-y-3 text-table">
                  {stats!.recentImports.map((i) => (
                    <li key={i.id}>
                      <Link href={`/imports/${i.id}`} className="font-medium text-primary hover:underline">
                        {i.name}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <ImportStatusBadge status={i.status} />
                        <span className="font-tabular text-caption text-muted-foreground">
                          {formatNumber(i.processedRows)} / {formatNumber(i.totalRows)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-section-title">Running jobs</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {loading ? (
                <SkeletonRows />
              ) : stats!.runningJobs.length ? (
                stats!.runningJobs.map((j) => (
                  <ProgressPanel
                    key={j.id}
                    label={j.type.replace(/-/g, " ")}
                    processed={j.processed}
                    total={j.total}
                    status={j.status}
                  />
                ))
              ) : (
                <p className="text-table text-muted-foreground">No background jobs running.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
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