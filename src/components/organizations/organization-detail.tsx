"use client";

import { OrgFavicon } from "@/components/org-favicon";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/error-state";
import { formatNumber, formatPercent } from "@/lib/format";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Detail = Awaited<ReturnType<typeof fetchDetail>>;

async function fetchDetail(orgId: string) {
  const res = await fetch(`/api/organizations/${orgId}`);
  if (!res.ok) throw new Error("not found");
  return res.json() as Promise<{
    organization: {
      id: string;
      name: string;
      domain: string | null;
      type: string;
      country: string | null;
      city: string | null;
      parent: { id: string; name: string } | null;
      website: string | null;
      prospectCount: number;
      emailsKnown: number;
      prospectsWithoutEmail: number;
      verification: {
        verified: number;
        likely: number;
        invalid: number;
        verifiedPct: number;
        likelyPct: number;
      };
      lastAnalysis: {
        id: string;
        startedAt: string;
        triggeredBy: string;
      } | null;
      genericEmails?: string[];
      notes?: string | null;
    };
    domains: {
      id: string;
      domain: string;
      type: string;
      isPrimary: boolean;
      isCurrent: boolean;
      mxProvider: string | null;
      isCatchAll: boolean | null;
      emailCount: number;
      firstSeenAt: string | null;
      lastSeenAt: string | null;
      _count: { evidence: number };
      addedByImport?: boolean;
    }[];
    domainSections: {
      domain: { id: string; domain: string };
      patterns: {
        id: string;
        pattern: string;
        status: string;
        confidence: number;
        matchCount: number;
        sampleSize: number;
        recentMatchCount: number;
        recentSampleSize: number;
        barWidth: number;
        notes: string | null;
        evidence: {
          prospectId: string;
          prospectName: string;
          source: string;
          observedAt: string;
        }[];
      }[];
    }[];
    aliases: { id: string; name: string }[];
    children: {
      id: string;
      name: string;
      prospectCount: number;
      topPattern: string | null;
    }[];
    analysisHistory: {
      id: string;
      startedAt: string;
      samplesConsidered: number;
      samplesExcluded: Record<string, number>;
      triggeredBy: string;
    }[];
  }>;
}

function statusBadge(status: string) {
  const colors: Record<string, string> = {
    ACTIVE: "bg-emerald-100 text-emerald-800",
    WEAK: "bg-amber-100 text-amber-800",
    STALE: "bg-zinc-200 text-zinc-700",
    CONFLICTED: "bg-red-100 text-red-800",
  };
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-caption font-medium ${colors[status] ?? "bg-muted"}`}
    >
      {status}
    </span>
  );
}

export function OrganizationDetail({ orgId }: { orgId: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [includeSubs, setIncludeSubs] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      setDetail(await fetchDetail(orgId));
    } catch {
      setError(true);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function recompute() {
    setBusy(true);
    const res = await fetch(`/api/organizations/${orgId}/patterns`, {
      method: "POST",
    });
    if (res.ok) {
      setDetail(await fetchDetail(orgId));
      toast.success("Patterns updated");
    } else toast.error("Recompute failed");
    setBusy(false);
  }

  async function checkDomains() {
    await fetch("/api/organizations/check-domains", { method: "POST" });
    toast.success("Domain check enqueued");
  }

  if (error) {
    return <ErrorState title="Organization not found" onRetry={() => void load()} />;
  }

  if (!detail) {
    return (
      <div className="flex justify-center p-12">
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const { organization, domains, domainSections, aliases, children, analysisHistory } =
    detail;
  const primary = domains.find((d) => d.isPrimary) ?? domains[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title={organization.name}
        breadcrumbs={[
          { label: "Organizations", href: "/organizations" },
          { label: organization.name },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void recompute()}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Recompute patterns
            </Button>
            <Button type="button" variant="outline" onClick={() => void checkDomains()}>
              Check domains
            </Button>
          </div>
        }
      />

      <Card>
        <CardContent className="flex flex-wrap items-start gap-4 p-6">
          <OrgFavicon domain={organization.domain} name={organization.name} size={48} />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
              <span>{organization.type}</span>
              {organization.city || organization.country ? (
                <span>
                  · {[organization.city, organization.country].filter(Boolean).join(", ")}
                </span>
              ) : null}
              {organization.parent ? (
                <span>
                  · Part of{" "}
                  <Link href={`/organizations/${organization.parent.id}`} className="underline">
                    {organization.parent.name}
                  </Link>
                </span>
              ) : null}
            </div>
            {primary ? (
              <p className="font-mono text-table">
                {primary.domain}
                {primary.mxProvider ? (
                  <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-caption">
                    {primary.mxProvider}
                  </span>
                ) : null}
                {primary.isCatchAll ? (
                  <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-caption text-amber-900">
                    Catch-all
                  </span>
                ) : null}
              </p>
            ) : null}
            {organization.website ? (
              <a
                href={organization.website}
                className="text-sm text-primary underline"
                target="_blank"
                rel="noreferrer"
              >
                {organization.website}
              </a>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Prospects" value={formatNumber(organization.prospectCount)} />
        <Stat label="Known emails" value={formatNumber(organization.emailsKnown)} />
        <Stat
          label="Verified"
          value={`${formatNumber(organization.verification.verified)} (${formatPercent(organization.verification.verifiedPct * 100, 0)})`}
        />
        <Stat
          label="Without email"
          value={formatNumber(organization.prospectsWithoutEmail)}
        />
      </div>

      {organization.lastAnalysis ? (
        <p className="text-caption text-muted-foreground">
          Last pattern analysis:{" "}
          {new Date(organization.lastAnalysis.startedAt).toLocaleString()} (
          {organization.lastAnalysis.triggeredBy})
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">Domains</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-table">
            <thead className="text-caption text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 text-left">Domain</th>
                <th className="py-2 text-left">Type</th>
                <th className="py-2 text-left">MX</th>
                <th className="py-2 text-right">Emails</th>
                <th className="py-2 text-right">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {domains.map((d) => (
                <tr key={d.id} className="border-b border-border/50">
                  <td className="py-2 font-mono">
                    {d.isPrimary ? "★ " : ""}
                    {d.domain}
                    {!d.isCurrent ? " (legacy)" : ""}
                    {d.addedByImport ? (
                      <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-caption font-sans text-sky-900">
                        Source: import
                      </span>
                    ) : null}
                  </td>
                  <td>{d.type}</td>
                  <td>{d.mxProvider ?? "—"}</td>
                  <td className="text-right font-tabular">{d.emailCount}</td>
                  <td className="text-right font-tabular">{d._count.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {organization.genericEmails?.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-section-title">Generic emails</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="font-mono text-table">
              {organization.genericEmails.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {domainSections.map((section) => (
        <Card key={section.domain.id}>
          <CardHeader>
            <CardTitle className="text-section-title">
              Patterns · {section.domain.domain}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!section.patterns.length ? (
              <p className="text-muted-foreground">No patterns learned for this domain yet.</p>
            ) : (
              section.patterns.map((p) => (
                <div key={p.id} className="rounded-lg border p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <code className="rounded bg-muted px-2 py-0.5">{p.pattern}</code>
                    {statusBadge(p.status)}
                    <span className="font-tabular text-caption text-muted-foreground">
                      {formatPercent(p.confidence * 100, 0)} · n={p.sampleSize} · recent{" "}
                      {p.recentMatchCount}/{p.recentSampleSize}
                    </span>
                  </div>
                  <QuickBar width={p.barWidth} />
                  {p.notes ? (
                    <p className="mt-1 text-caption text-muted-foreground">{p.notes}</p>
                  ) : null}
                  {p.evidence.length ? (
                    <ul className="mt-2 space-y-1 text-caption">
                      {p.evidence.map((e) => (
                        <li key={e.prospectId + e.observedAt}>
                          <Link
                            href={`/prospects?p=${e.prospectId}`}
                            className="text-primary underline"
                          >
                            {e.prospectName}
                          </Link>{" "}
                          · {e.source} · {new Date(e.observedAt).toLocaleDateString()}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">Analysis history</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-table">
          {analysisHistory.map((r) => (
            <div key={r.id} className="flex flex-wrap justify-between gap-2 border-b py-2">
              <span>
                {new Date(r.startedAt).toLocaleString()} · {r.triggeredBy}
              </span>
              <span className="text-caption text-muted-foreground">
                {r.samplesConsidered} samples · excluded:{" "}
                {Object.entries(r.samplesExcluded ?? {})
                  .filter(([, v]) => v > 0)
                  .map(([k, v]) => `${k}:${v}`)
                  .join(", ") || "none"}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      {aliases.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-section-title">Aliases</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {aliases.map((a) => (
              <span key={a.id} className="rounded-full border px-3 py-1 text-caption">
                {a.name}
              </span>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {children.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-section-title">Subsidiaries</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {children.map((c) => (
              <div key={c.id} className="flex justify-between text-table">
                <Link href={`/organizations/${c.id}`} className="font-medium text-primary underline">
                  {c.name}
                </Link>
                <span className="text-muted-foreground">
                  {c.prospectCount} prospects · {c.topPattern ?? "no pattern"}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-section-title">Prospects</CardTitle>
          <label className="flex items-center gap-2 text-caption">
            <input
              type="checkbox"
              checked={includeSubs}
              onChange={(e) => setIncludeSubs(e.target.checked)}
            />
            Include subsidiaries
          </label>
        </CardHeader>
        <CardContent>
          <Link
            href={`/prospects?organizationId=${orgId}${includeSubs ? "&includeOrgSubsidiaries=true" : ""}`}
            className="text-primary underline"
          >
            Open prospects grid for this organization →
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-caption text-muted-foreground">{label}</p>
        <p className="font-tabular text-lg font-semibold">{value}</p>
      </CardContent>
    </Card>
  );
}

function QuickBar({ width }: { width: number }) {
  return (
    <div className="h-2 w-full max-w-md rounded bg-muted">
      <div className="h-full rounded bg-primary/70" style={{ width: `${Math.min(100, width * 100)}%` }} />
    </div>
  );
}