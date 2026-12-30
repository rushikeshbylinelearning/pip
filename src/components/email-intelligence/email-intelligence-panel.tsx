"use client";

import type { EmailCandidate, CandidatePlausibilityLabel } from "@/modules/intelligence/candidates";
import {
  clearEmailBulkContext,
  loadEmailBulkContext,
  type EmailBulkContext,
} from "@/lib/email-bulk-context";
import { OrgFavicon } from "@/components/org-favicon";
import { PageHeader } from "@/components/page-header";
import { ProgressPanel } from "@/components/progress-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { Check, Copy, Loader2, Save } from "lucide-react";
import Link from "next/link";
import { usePaidEnrichment } from "@/lib/use-paid-enrichment";
import { ProspectPermutationsDialog } from "@/components/prospects/prospect-permutations-dialog";
import { useCallback, useEffect, useState } from "react";

type Tab = "single" | "bulk" | "verification" | "accuracy";

type OrgOption = { id: string; name: string; domain: string | null };
type ProspectOption = {
  id: string;
  firstName: string;
  lastName: string;
  organizationName: string | null;
};

export function EmailIntelligencePanel({ initialTab }: { initialTab?: Tab }) {
  const paidEnrichment = usePaidEnrichment();
  const [tab, setTab] = useState<Tab>(
    initialTab === "bulk" || initialTab === "verification" || initialTab === "accuracy"
      ? initialTab
      : "single",
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Email intelligence"
        description="Generate candidate addresses and run bulk enrichment jobs."
      />

      <div
        className="inline-flex rounded-lg border border-border bg-muted/40 p-1"
        role="tablist"
        aria-label="Email intelligence mode"
      >
        {(
          [
            ["single", "Single"],
            ["bulk", "Bulk"],
            ...(paidEnrichment === true ? ([["verification", "Verification"]] as const) : []),
            ["accuracy", "Accuracy"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={cn(
              "rounded-md px-4 py-1.5 text-table font-medium transition-colors",
              tab === key
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "single" ? (
        <SingleTab />
      ) : tab === "bulk" ? (
        <BulkTab paidEnrichment={paidEnrichment === true} />
      ) : tab === "verification" ? (
        paidEnrichment ? <VerificationTab /> : null
      ) : (
        <AccuracyTab />
      )}
    </div>
  );
}

function SingleTab() {
  const [permOpen, setPermOpen] = useState(false);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [domain, setDomain] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [orgQuery, setOrgQuery] = useState("");
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [prospectQ, setProspectQ] = useState("");
  const [prospects, setProspects] = useState<ProspectOption[]>([]);
  const [linkedProspectId, setLinkedProspectId] = useState("");
  const [candidates, setCandidates] = useState<EmailCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);

  useEffect(() => {
    if (!orgQuery.trim()) {
      setOrgs([]);
      return;
    }
    const t = setTimeout(() => {
      void fetch(`/api/organizations?q=${encodeURIComponent(orgQuery)}`)
        .then((r) => r.json())
        .then((d: { organizations: OrgOption[] }) => setOrgs(d.organizations ?? []));
    }, 200);
    return () => clearTimeout(t);
  }, [orgQuery]);

  useEffect(() => {
    if (!prospectQ.trim()) {
      setProspects([]);
      return;
    }
    const t = setTimeout(() => {
      const params = new URLSearchParams({
        q: prospectQ,
        startRow: "0",
        endRow: "15",
        sortModel: "[]",
        filterModel: "{}",
      });
      void fetch(`/api/prospects?${params}`)
        .then((r) => r.json())
        .then((d: { rows: ProspectOption[] }) => setProspects(d.rows ?? []));
    }, 250);
    return () => clearTimeout(t);
  }, [prospectQ]);

  async function run() {
    setLoading(true);
    const res = await fetch("/api/email-intelligence/candidates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
        first,
        last,
        domain,
        organizationId: organizationId || undefined,
        prospectId: linkedProspectId || undefined,
      }),
    });
    setLoading(false);
    if (!res.ok) {
      toast.error("Could not generate candidates");
      return;
    }
    const data = (await res.json()) as { candidates: EmailCandidate[] };
    setCandidates(data.candidates);
    setExplanation(null);
  }

  async function explain() {
    const top = candidates[0];
    if (!top) return;
    setExplaining(true);
    const res = await fetch("/api/email-intelligence/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        first,
        last,
        domain,
        organizationName: orgQuery || null,
        top: {
          email: top.email,
          pattern: top.pattern,
          plausibility: top.plausibility,
          whyText: top.whyText ?? top.why,
        },
        second: candidates[1]
          ? {
              email: candidates[1].email,
              pattern: candidates[1].pattern,
              plausibility: candidates[1].plausibility,
              whyText: candidates[1].whyText ?? candidates[1].why,
            }
          : undefined,
      }),
    });
    setExplaining(false);
    if (!res.ok) {
      toast.error("Could not explain");
      return;
    }
    const data = (await res.json()) as { explanation: string };
    setExplanation(data.explanation);
  }

  function pickOrg(o: OrgOption) {
    setOrganizationId(o.id);
    setOrgQuery(o.name);
    if (o.domain) setDomain(o.domain);
    setOrgs([]);
  }

  function pickProspect(p: ProspectOption): void {
    setLinkedProspectId(p.id);
    setFirst(p.firstName);
    setLast(p.lastName);
    setProspectQ(`${p.firstName} ${p.lastName}`);
    setProspects([]);
  }

  async function saveCandidate(c: EmailCandidate) {
    if (!linkedProspectId) {
      toast.error("Link a prospect first");
      return;
    }
    const res = await fetch("/api/email-intelligence/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prospectId: linkedProspectId,
        email: c.email,
        pattern: c.pattern,
        score: c.score,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error((data as { error?: string }).error ?? "Save failed");
      return;
    }
    toast.success("Saved to prospect");
  }

  void linkedinUrl;

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-section-title">Person & organization</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="First name">
              <Input value={first} onChange={(e) => setFirst(e.target.value)} />
            </Field>
            <Field label="Last name">
              <Input value={last} onChange={(e) => setLast(e.target.value)} />
            </Field>
          </div>
          <Field label="Organization">
            <OrgCombo
              orgQuery={orgQuery}
              orgs={orgs}
              onQueryChange={(v) => {
                setOrgQuery(v);
                setOrganizationId("");
              }}
              onPick={pickOrg}
            />
          </Field>
          <Field label="Domain">
            <Input
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="font-mono"
            />
          </Field>
          <Field label="LinkedIn (optional)">
            <Input value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} />
          </Field>
          <Field label="Link to prospect (for save)">
            <div className="relative">
              <Input
                value={prospectQ}
                onChange={(e) => setProspectQ(e.target.value)}
                placeholder="Search prospects…"
              />
              {prospects.length ? (
                <ul className="absolute z-10 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-border bg-popover text-table shadow-md">
                  {prospects.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        className="block w-full px-3 py-2 text-left hover:bg-muted"
                        onClick={() => pickProspect(p)}
                      >
                        {p.firstName} {p.lastName}
                        {p.organizationName ? ` · ${p.organizationName}` : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={loading || !first || !last || !domain}
              onClick={() => void run()}
            >
              {loading ? <Loader2 className="size-4 animate-spin" /> : null}
              Find email
            </Button>
            {linkedProspectId ? (
              <Button
                type="button"
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={() => setPermOpen(true)}
              >
                Enrich
              </Button>
            ) : null}
          </div>
          {linkedProspectId ? (
            <ProspectPermutationsDialog
              prospectId={linkedProspectId}
              open={permOpen}
              onOpenChange={setPermOpen}
            />
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-section-title">Results</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {candidates.length ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={explaining}
              onClick={() => void explain()}
            >
              {explaining ? <Loader2 className="size-4 animate-spin" /> : null}
              Explain
            </Button>
          ) : null}
          {explanation ? (
            <p className="rounded-lg border border-border bg-muted/40 p-3 text-caption">{explanation}</p>
          ) : null}
          <CandidateList
            candidates={candidates}
            onSave={linkedProspectId ? (c) => void saveCandidate(c) : undefined}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-caption text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function OrgCombo({
  orgQuery,
  orgs,
  onQueryChange,
  onPick,
}: {
  orgQuery: string;
  orgs: OrgOption[];
  onQueryChange: (v: string) => void;
  onPick: (o: OrgOption) => void;
}) {
  return (
    <div className="relative">
      <Input
        value={orgQuery}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="Search organization…"
      />
      {orgs.length ? (
        <ul className="absolute z-10 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-border bg-popover text-table shadow-md">
          {orgs.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted"
                onClick={() => onPick(o)}
              >
                <OrgFavicon domain={o.domain} name={o.name} />
                <span>{o.name}</span>
                {o.domain ? (
                  <span className="font-mono text-caption text-muted-foreground">{o.domain}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function BulkTab({ paidEnrichment }: { paidEnrichment: boolean }) {
  const [ctx, setCtx] = useState<EmailBulkContext | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<{
    status: string;
    total: number;
    processed: number;
    errors: number;
  } | null>(null);
  const [confirmLarge, setConfirmLarge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyCount, setVerifyCount] = useState<number | null>(null);
  const [verifyJobId, setVerifyJobId] = useState<string | null>(null);
  const [verifyJob, setVerifyJob] = useState<typeof job>(null);
  const [starting, setStarting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyEstimate, setVerifyEstimate] = useState<{
    count: number;
    estimatedCredits: number;
    remainingBudget: number;
  } | null>(null);
  const [aiEstimate, setAiEstimate] = useState<{
    enabled: boolean;
    triggered: number;
    estimatedCalls: number;
    estimatedCostUsd: number;
  } | null>(null);

  const refreshCount = useCallback(async (context: EmailBulkContext | null) => {
    if (!context) return;
    const res = await fetch("/api/email-intelligence/bulk/count", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filter: context.filter,
        prospectIds: context.prospectIds,
      }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      count: number;
      ai?: {
        enabled: boolean;
        triggered: number;
        estimatedCalls: number;
        estimatedCostUsd: number;
      };
    };
    setCount(data.count);
    if (data.ai) setAiEstimate(data.ai);
    const vres = await fetch("/api/email-intelligence/verify/bulk/count", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filter: context.filter,
        prospectIds: context.prospectIds,
      }),
    });
    if (vres.ok) {
      const vdata = (await vres.json()) as { count: number };
      setVerifyCount(vdata.count);
    }
    const eres = await fetch("/api/email-intelligence/verify/bulk/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filter: context.filter,
        prospectIds: context.prospectIds,
      }),
    });
    if (eres.ok) {
      setVerifyEstimate(
        (await eres.json()) as {
          count: number;
          estimatedCredits: number;
          remainingBudget: number;
        },
      );
    }
  }, []);

  useEffect(() => {
    const stored = loadEmailBulkContext();
    setCtx(stored);
    if (stored) void refreshCount(stored);
  }, [refreshCount]);

  useEffect(() => {
    if (!jobId) return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/jobs/${jobId}`);
      if (!res.ok) return;
      const data = (await res.json()) as { job: typeof job };
      setJob(data.job);
      if (data.job?.status === "COMPLETED" || data.job?.status === "FAILED") {
        clearInterval(t);
        if (data.job.status === "COMPLETED") toast.success("Bulk generate completed");
        else toast.error("Bulk generate failed");
      }
    }, 2000);
    return () => clearInterval(t);
  }, [jobId]);

  useEffect(() => {
    if (!verifyJobId) return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/jobs/${verifyJobId}`);
      if (!res.ok) return;
      const data = (await res.json()) as { job: typeof job };
      setVerifyJob(data.job);
      if (data.job?.status === "COMPLETED" || data.job?.status === "FAILED") {
        clearInterval(t);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [verifyJobId]);

  async function startVerify() {
    if (!ctx) return;
    const credits = verifyEstimate?.estimatedCredits ?? verifyCount ?? 0;
    const remaining = verifyEstimate?.remainingBudget ?? 0;
    if (
      !window.confirm(
        `This will use about ${credits} credits (budget remaining: ${remaining}). Continue?`,
      )
    ) {
      return;
    }
    setVerifying(true);
    const res = await fetch("/api/email-intelligence/verify/bulk/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filter: ctx.filter,
        prospectIds: ctx.prospectIds,
        confirm: true,
      }),
    });
    setVerifying(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(data.error ?? "Could not start verify job");
      return;
    }
    const data = (await res.json()) as { jobId: string };
    setVerifyJobId(data.jobId);
    toast.success("Verification job started");
  }

  async function start(forceLarge = false) {
    if (!ctx) return;
    if (aiEstimate?.enabled && aiEstimate.estimatedCalls > 0) {
      if (
        !window.confirm(
          `AI: about ${aiEstimate.estimatedCalls} calls (~$${aiEstimate.estimatedCostUsd.toFixed(3)}) on ${aiEstimate.triggered} triggered rows. Continue?`,
        )
      ) {
        return;
      }
    }
    setError(null);
    setStarting(true);
    const res = await fetch("/api/email-intelligence/bulk/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filter: ctx.filter,
        prospectIds: ctx.prospectIds,
        confirmLarge: forceLarge || confirmLarge || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setStarting(false);
    if (!res.ok) {
      if (data.error === "CONFIRM_LARGE") {
        setError(
          `${formatNumber(data.count as number)} prospects match. Confirm to continue.`,
        );
        setCount(data.count as number);
        return;
      }
      toast.error((data.error as string) ?? "Could not start job");
      return;
    }
    setJobId(data.jobId as string);
    setJob({
      status: "PENDING",
      total: data.count as number,
      processed: 0,
      errors: 0,
    });
    clearEmailBulkContext();
    toast.success("Bulk job started");
  }

  const scopeLabel = ctx?.prospectIds?.length
    ? `${formatNumber(ctx.prospectIds.length)} selected prospects`
    : ctx?.filter
      ? "Current filter from prospects"
      : null;

  return (
    <div className="mx-auto max-w-[1200px] space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">Bulk email generation</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-table">
          <p className="text-muted-foreground">
            Generates the top-scored email for prospects <strong>without an email</strong> whose
            organization has a domain. From{" "}
            <Link href="/prospects" className="text-primary hover:underline">
              Prospects
            </Link>
            , use the bulk toolbar → “Generate emails (bulk)” to send the current filter or selection
            here.
          </p>
          {ctx ? (
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-caption">
              Scope: {scopeLabel}
            </p>
          ) : (
            <p className="text-caption text-muted-foreground">No bulk context loaded yet.</p>
          )}
          {count != null ? (
            <p>
              Estimated eligible:{" "}
              <span className="font-tabular font-semibold">{formatNumber(count)}</span>
            </p>
          ) : null}
          {aiEstimate?.enabled ? (
            <p className="text-caption text-muted-foreground">
              AI would run on {formatNumber(aiEstimate.triggered)} of these (
              {formatNumber(aiEstimate.estimatedCalls)} calls, ~$
              {aiEstimate.estimatedCostUsd.toFixed(3)}). Stops if the monthly budget is exhausted.
            </p>
          ) : null}
          {error ? <p className="text-caption text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={!ctx || count === 0 || starting}
              onClick={() => void start()}
            >
              {starting ? <Loader2 className="size-4 animate-spin" /> : null}
              Start job
            </Button>
            {error?.includes("Confirm") ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setConfirmLarge(true);
                  void start(true);
                }}
              >
                Confirm large run
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                clearEmailBulkContext();
                setCtx(null);
                setCount(null);
              }}
            >
              Clear context
            </Button>
          </div>
          {job ? (
            <ProgressPanel
              label="Generate emails"
              processed={job.processed}
              total={job.total}
              status={job.status}
            />
          ) : null}
        </CardContent>
      </Card>

      {paidEnrichment ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-section-title">Bulk domain checks</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-table">
            {verifyCount != null ? (
              <p className="text-muted-foreground">
                Emails to verify:{" "}
                <span className="font-tabular font-medium text-foreground">
                  {formatNumber(verifyCount)}
                </span>
                {verifyEstimate ? (
                  <>
                    {" "}
                    · ~{formatNumber(verifyEstimate.estimatedCredits)} credits ·{" "}
                    {formatNumber(verifyEstimate.remainingBudget)} remaining
                  </>
                ) : null}
              </p>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={!ctx || verifyCount === 0 || verifying}
              onClick={() => void startVerify()}
            >
              {verifying ? <Loader2 className="size-4 animate-spin" /> : null}
              Start domain checks
            </Button>
            {verifyJob ? (
              <ProgressPanel
                label="Verify domains"
                processed={verifyJob.processed}
                total={verifyJob.total}
                status={verifyJob.status}
              />
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <BulkEnrichCard ctx={ctx} paidEnrichment={paidEnrichment} />
    </div>
  );
}

function BulkEnrichCard({
  ctx,
  paidEnrichment,
}: {
  ctx: EmailBulkContext | null;
  paidEnrichment: boolean;
}) {
  const [estimate, setEstimate] = useState<{
    total: number;
    freeExisting?: number;
    freePattern?: number;
    needProvider?: number;
    maxCredits?: number;
    paidEnrichment?: boolean;
    topCandidateOnly?: boolean;
  } | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<{
    status: string;
    total: number;
    processed: number;
    errors: number;
    payload?: {
      foundFree?: number;
      foundProvider?: number;
      notFound?: number;
      creditsUsed?: number;
    };
  } | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!ctx) return;
    void fetch("/api/email-intelligence/enrich/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filter: ctx.filter,
        prospectIds: ctx.prospectIds,
      }),
    })
      .then((r) => r.json())
      .then(setEstimate)
      .catch(() => setEstimate(null));
  }, [ctx]);

  useEffect(() => {
    if (!jobId) return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/jobs/${jobId}`);
      if (!res.ok) return;
      const data = (await res.json()) as { job: typeof job };
      setJob(data.job);
      if (data.job?.status === "COMPLETED" || data.job?.status === "FAILED") {
        clearInterval(t);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [jobId]);

  async function start() {
    if (!ctx || !estimate) return;
    if (paidEnrichment) {
      const free = (estimate.freeExisting ?? 0) + (estimate.freePattern ?? 0);
      if (
        !window.confirm(
          `${formatNumber(estimate.total)} prospects: ${formatNumber(free)} can be solved free, ${formatNumber(estimate.needProvider ?? 0)} may need providers (up to ${formatNumber(estimate.maxCredits ?? 0)} credits). Continue?`,
        )
      ) {
        return;
      }
    } else if (!window.confirm(`Save the top pattern guess for ${formatNumber(estimate.total)} prospects?`)) {
      return;
    }
    setStarting(true);
    const res = await fetch("/api/email-intelligence/enrich/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filter: ctx.filter,
        prospectIds: ctx.prospectIds,
        confirm: true,
      }),
    });
    setStarting(false);
    if (!res.ok) {
      toast.error("Could not start enrich job");
      return;
    }
    const data = (await res.json()) as { jobId: string };
    setJobId(data.jobId);
    toast.success("Enrich job started");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-section-title">Bulk Enrich</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-table">
        {estimate ? (
          paidEnrichment ? (
            <p className="text-muted-foreground">
              {formatNumber((estimate.freeExisting ?? 0) + (estimate.freePattern ?? 0))} free from
              your data · {formatNumber(estimate.needProvider ?? 0)} may use providers · up to{" "}
              {formatNumber(estimate.maxCredits ?? 0)} credits
            </p>
          ) : (
            <p className="text-muted-foreground">
              Saves one top-ranked permutation per prospect as a candidate (no provider lookups).
            </p>
          )
        ) : (
          <p className="text-muted-foreground">Load a prospect selection to run bulk enrich.</p>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={!ctx || !estimate || starting}
          onClick={() => void start()}
        >
          {starting ? <Loader2 className="size-4 animate-spin" /> : null}
          Enrich
        </Button>
        {job ? (
          <>
            <ProgressPanel
              label="Enrich"
              processed={job.processed}
              total={job.total}
              status={job.status}
            />
            {job.status === "COMPLETED" && job.payload ? (
              <p className="text-caption text-muted-foreground">
                Saved top guess {formatNumber(job.payload.foundFree ?? 0)} · not found{" "}
                {formatNumber(job.payload.notFound ?? 0)}
                {paidEnrichment ? (
                  <>
                    {" "}
                    · by provider {formatNumber(job.payload.foundProvider ?? 0)} · credits used{" "}
                    {formatNumber(job.payload.creditsUsed ?? 0)}
                  </>
                ) : null}
              </p>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function CandidateList({
  candidates,
  onSave,
  compact,
}: {
  candidates: EmailCandidate[];
  onSave?: (c: EmailCandidate) => void;
  compact?: boolean;
}) {
  if (!candidates.length) {
    return (
      <p className="text-table text-muted-foreground">
        Run a search to see ranked candidates here.
      </p>
    );
  }

  return (
    <ul className={cn("space-y-2", compact && "text-caption")}>
      {candidates.map((c, i) => (
        <CandidateRow key={c.email} candidate={c} rank={i + 1} highlight={i === 0} onSave={onSave} />
      ))}
    </ul>
  );
}

function CandidateRow({
  candidate: c,
  rank,
  highlight,
  onSave,
}: {
  candidate: EmailCandidate;
  rank: number;
  highlight: boolean;
  onSave?: (c: EmailCandidate) => void;
}) {
  return (
    <li
      className={cn(
        "rounded-lg border border-border p-3",
        highlight && "border-primary/40 bg-primary/5",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-tabular text-caption text-muted-foreground">#{rank}</span>
            <span className="font-mono text-table font-medium">{c.email}</span>
            <code className="rounded-md bg-muted px-1.5 py-0.5 text-caption">{c.pattern}</code>
            <PlausibilityBadge label={c.label} />
            {c.patternConfidence ? (
              <span className="text-caption text-muted-foreground">
                Pattern {c.patternConfidence.matchCount}/{c.patternConfidence.sampleSize}
              </span>
            ) : null}
            {c.verificationStatus ? (
              <span className="text-caption">{c.verificationStatus}</span>
            ) : null}
            {c.takenBy ? (
              <span className="text-caption text-amber-700">taken by {c.takenBy}</span>
            ) : null}
            {c.aiInfluenced ? (
              <span
                className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-caption text-violet-800 dark:text-violet-300"
                title={c.aiNote ?? "AI influenced this candidate"}
              >
                AI
              </span>
            ) : null}
          </p>
          <p className="text-caption text-zinc-500 dark:text-zinc-400">{c.whyText ?? c.why}</p>
          {c.aiNote ? (
            <p className="text-caption text-violet-800 dark:text-violet-300" title={c.aiNote}>
              {c.aiNote}
            </p>
          ) : null}
        </div>
        <ScoreMeter score={c.plausibility ?? c.score} breakdown={c.breakdown} scores={c.scores} />
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {c.id ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => void candidateAction(c.id!, "select")}
            >
              Select
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => void candidateAction(c.id!, "reject")}
            >
              Reject
            </Button>
          </>
        ) : null}
        {onSave ? (
          <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => onSave(c)}>
            <Save className="size-3.5" />
            Select
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8"
          onClick={async () => {
            await navigator.clipboard.writeText(c.email);
            toast.success("Copied");
          }}
        >
          <Copy className="size-3.5" />
          Copy
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8"
          onClick={() => {
            if (c.id) void candidateAction(c.id, "verify");
            else toast.info("Link a prospect and generate to verify this address.");
          }}
        >
          <Check className="size-3.5" />
          Verify
        </Button>
      </div>
    </li>
  );
}

async function candidateAction(id: string, action: "select" | "reject" | "promote" | "verify") {
  const res = await fetch(`/api/email-intelligence/candidates/${id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
  if (!res.ok) {
    toast.error("Could not update candidate");
    return;
  }
  toast.success(action === "reject" ? "Rejected" : "Updated");
}

function PlausibilityBadge({ label }: { label: CandidatePlausibilityLabel }) {
  const tone =
    label === "LIKELY"
      ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
      : label === "POSSIBLE"
        ? "bg-amber-500/10 text-amber-900 dark:text-amber-300"
        : "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300";
  return (
    <span className={cn("rounded-md px-2 py-0.5 text-caption font-medium", tone)}>{label}</span>
  );
}

function ScoreMeter({
  score,
  breakdown,
  scores,
}: {
  score: number;
  breakdown: EmailCandidate["breakdown"];
  scores?: EmailCandidate["scores"];
}) {
  const pct = Math.min(100, Math.max(0, Math.round(score)));
  const title = scores
    ? `pattern ${fmt01(scores.patternStrength)} · domain ${fmt01(scores.domainConfidence)} · identity ${fmt01(scores.identityMatch)} · evidence ${fmt01(scores.evidenceQuality)}${scores.aiAssessment != null ? ` · ai ${fmt01(scores.aiAssessment)}` : ""}`
    : breakdownTitle({ score, breakdown } as EmailCandidate);
  return (
    <div className="w-28 shrink-0 text-right" title={title}>
      <p className="font-tabular text-table font-semibold">{pct}</p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-0.5 text-caption text-muted-foreground">Plausibility</p>
    </div>
  );
}

function fmt01(n: number | null | undefined): string {
  if (n == null) return "—";
  return `${Math.round(n * 100)}%`;
}

/** Used by prospect drawer and other surfaces. */
export function CandidateTable({
  candidates,
  onSave,
  compact,
}: {
  candidates: EmailCandidate[];
  onSave?: (c: EmailCandidate) => void;
  compact?: boolean;
}) {
  return <CandidateList candidates={candidates} onSave={onSave} compact={compact} />;
}

function VerificationTab() {
  const [data, setData] = useState<{
    budget: {
      monthlyUsed: number;
      monthlyBudget: number;
      remaining: number;
    };
    breakdown: Record<string, number>;
    recentJobs: Array<{
      id: string;
      status: string;
      total: number;
      processed: number;
      errors: number;
      createdAt: string;
      payload: { creditsSpent?: number; stoppedReason?: string } | null;
    }>;
  } | null>(null);

  useEffect(() => {
    void fetch("/api/email-intelligence/verification")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData(null));
  }, []);

  if (!data) {
    return <p className="text-table text-muted-foreground">Loading verification stats…</p>;
  }

  const entries = Object.entries(data.breakdown);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">Credits this month</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-table">
          <p className="font-tabular text-2xl font-semibold">
            {formatNumber(data.budget.monthlyUsed)}
            <span className="text-base font-normal text-muted-foreground">
              {" "}
              / {formatNumber(data.budget.monthlyBudget)}
            </span>
          </p>
          <p className="text-caption text-muted-foreground">
            {formatNumber(data.budget.remaining)} remaining across monthly, daily, and per-user caps
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">Provider results</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-table">
          {entries.length ? (
            entries.map(([k, v]) => (
              <div key={k} className="flex justify-between">
                <span>{k.replace(/_/g, " ")}</span>
                <span className="font-tabular">{formatNumber(v)}</span>
              </div>
            ))
          ) : (
            <p className="text-muted-foreground">No provider checks this month.</p>
          )}
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-section-title">Recent bulk jobs</CardTitle>
        </CardHeader>
        <CardContent>
          {data.recentJobs.length ? (
            <ul className="space-y-2 text-table">
              {data.recentJobs.map((j) => (
                <li key={j.id} className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0">
                  <span>
                    {j.status} · {formatNumber(j.processed)}/{formatNumber(j.total)}
                    {j.payload?.stoppedReason === "BUDGET_EXCEEDED" ? " · stopped at budget" : ""}
                  </span>
                  <span className="text-caption text-muted-foreground">{j.createdAt.slice(0, 16)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No bulk verification jobs yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function breakdownTitle(c: EmailCandidate): string {
  const b = c.breakdown;
  return `pattern ${(b.patternScore * 100).toFixed(0)}% · evidence ${(b.evidenceScore * 100).toFixed(0)}% · domain ${(b.domainScore * 100).toFixed(0)}%`;
}

function AccuracyTab() {
  const [data, setData] = useState<{
    latest: {
      sampleSize: number;
      top1Hits: number;
      top3Hits: number;
      missed: number;
      top1Rate: number;
      top3Rate: number;
      likelyTop1: number;
      byLabel: Record<string, { n: number; top1: number; top3: number }>;
      byPatternStatus: Record<string, { n: number; top1: number; top3: number }>;
      byMxProvider: Record<string, { n: number; top1: number; top3: number }>;
      suggestedThresholds: { likelyThreshold?: number } | null;
      startedAt: string;
      aiComparison?: {
        triggeredN: number;
        offTop1Rate: number;
        offTop3Rate: number;
        onTop1Rate: number;
        onTop3Rate: number;
        extraTop1Hits: number;
        costUsd: number;
        costPerExtraHit: number | null;
        improved: boolean;
      } | null;
    } | null;
    history: Array<{
      id: string;
      startedAt: string;
      sampleSize: number;
      top1Hits: number;
      top3Hits: number;
      missed: number;
    }>;
  } | null>(null);
  const [running, setRunning] = useState(false);

  const reload = useCallback(() => {
    void fetch("/api/email-intelligence/accuracy")
      .then((r) => r.json())
      .then(setData);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  async function runEval() {
    setRunning(true);
    const res = await fetch("/api/email-intelligence/accuracy/run", { method: "POST" });
    setRunning(false);
    if (!res.ok) {
      toast.error("Could not start evaluation");
      return;
    }
    toast.success("Accuracy job started");
    setTimeout(reload, 3000);
  }

  async function applySuggested() {
    const res = await fetch("/api/email-intelligence/accuracy/apply-thresholds", {
      method: "POST",
    });
    if (!res.ok) {
      toast.error("No suggested thresholds");
      return;
    }
    toast.success("Thresholds applied — re-running evaluation");
    setTimeout(reload, 3000);
  }

  const latest = data?.latest;
  const likelyLow = latest != null && latest.likelyTop1 < 0.7 && latest.sampleSize > 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-section-title">Holdout accuracy</CardTitle>
          <Button type="button" size="sm" onClick={() => void runEval()} disabled={running}>
            {running ? <Loader2 className="size-4 animate-spin" /> : null}
            Run evaluation
          </Button>
        </CardHeader>
        <CardContent className="space-y-4 text-table">
          {latest ? (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Top-1 hit rate" value={`${Math.round(latest.top1Rate * 100)}%`} />
                <Stat label="Top-3 hit rate" value={`${Math.round(latest.top3Rate * 100)}%`} />
                <Stat
                  label="LIKELY top-1"
                  value={`${Math.round(latest.likelyTop1 * 100)}%`}
                />
              </div>
              <p className="text-caption text-muted-foreground">
                Sample {formatNumber(latest.sampleSize)} · missed {formatNumber(latest.missed)} ·{" "}
                {latest.startedAt.slice(0, 16)}
              </p>
              {likelyLow ? (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                  <p>
                    LIKELY candidates hit below 70%. Consider raising the LIKELY threshold
                    {latest.suggestedThresholds?.likelyThreshold
                      ? ` to ${latest.suggestedThresholds.likelyThreshold}`
                      : ""}
                    .
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    className="mt-2"
                    onClick={() => void applySuggested()}
                  >
                    Apply suggested thresholds
                  </Button>
                </div>
              ) : null}
              {latest.aiComparison ? (
                <div className="rounded-lg border border-border p-3 space-y-1">
                  <p className="text-caption font-medium">AI on vs off (triggered subset)</p>
                  <p className="text-caption text-muted-foreground">
                    n={formatNumber(latest.aiComparison.triggeredN)} · off top-1{" "}
                    {Math.round(latest.aiComparison.offTop1Rate * 100)}% · on top-1{" "}
                    {Math.round(latest.aiComparison.onTop1Rate * 100)}% · extra hits{" "}
                    {latest.aiComparison.extraTop1Hits} · cost $
                    {latest.aiComparison.costUsd.toFixed(3)}
                    {latest.aiComparison.costPerExtraHit != null
                      ? ` · $${latest.aiComparison.costPerExtraHit.toFixed(3)} per extra hit`
                      : ""}
                  </p>
                  {!latest.aiComparison.improved ? (
                    <p className="text-caption text-amber-800 dark:text-amber-300">
                      AI did not improve top-1 hit rate on the triggered subset — safe to leave it off.
                    </p>
                  ) : null}
                </div>
              ) : null}
              <BucketTable title="By plausibility label" rows={latest.byLabel} />
              <BucketTable title="By pattern status" rows={latest.byPatternStatus} />
              <BucketTable title="By MX provider" rows={latest.byMxProvider} />
            </>
          ) : (
            <p className="text-muted-foreground">No evaluation runs yet.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">History</CardTitle>
        </CardHeader>
        <CardContent>
          {data?.history.length ? (
            <ul className="space-y-2 text-table">
              {data.history.map((r) => (
                <li key={r.id} className="flex justify-between gap-2 border-b border-border pb-2">
                  <span>
                    {r.startedAt.slice(0, 16)} · n={formatNumber(r.sampleSize)} · top-1{" "}
                    {r.sampleSize ? Math.round((r.top1Hits / r.sampleSize) * 100) : 0}%
                  </span>
                  <span className="text-caption text-muted-foreground">
                    missed {formatNumber(r.missed)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No history.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-caption text-muted-foreground">{label}</p>
      <p className="font-tabular text-2xl font-semibold">{value}</p>
    </div>
  );
}

function BucketTable({
  title,
  rows,
}: {
  title: string;
  rows: Record<string, { n: number; top1: number; top3: number }> | null | undefined;
}) {
  const entries = Object.entries(rows ?? {});
  if (!entries.length) return null;
  return (
    <div>
      <p className="mb-1 text-caption font-medium">{title}</p>
      <ul className="space-y-1 text-caption">
        {entries.map(([k, v]) => (
          <li key={k} className="flex justify-between">
            <span>{k}</span>
            <span className="font-tabular">
              top-1 {v.n ? Math.round((v.top1 / v.n) * 100) : 0}% · n={v.n}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}