"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PATTERN_GROUPS } from "@/modules/intelligence/email-pattern-library";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type PermRow = {
  email: string;
  patternKey: string;
  template: string;
  group: string;
  label: string;
  labelDetail?: string;
  takenBy?: string | null;
  rejected?: boolean;
  savedOnProspect?: boolean;
  score?: number;
};

export type PermutationBundle = {
  organizationName?: string | null;
  first: string;
  middle: string;
  last: string;
  domain: string;
  domainOptions: string[];
  count: number;
  best: PermRow | null;
  permutations: PermRow[];
};

export type CombinationMode = "enrich" | "all";

const ORG_LABELS = new Set(["Most likely", "Probable", "Seen at this domain"]);
const LIKELY_LABELS = new Set([
  "Already saved",
  "Most likely",
  "Probable",
  "Seen at this domain",
  "Common pattern",
]);

export function ProspectPermutationsDialog({
  prospectId,
  open,
  onOpenChange,
  onSaved,
}: {
  prospectId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>All possible emails</DialogTitle>
        </DialogHeader>
        {open ? (
          <ProspectEmailCombinationsPanel
            prospectId={prospectId}
            mode="all"
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function ProspectEmailCombinationsPanel({
  prospectId,
  mode,
  organizationName,
  onSaved,
}: {
  prospectId: string;
  mode: CombinationMode;
  organizationName?: string | null;
  onSaved?: () => void;
}) {
  const [bundle, setBundle] = useState<PermutationBundle | null>(null);
  const [first, setFirst] = useState("");
  const [middle, setMiddle] = useState("");
  const [last, setLast] = useState("");
  const [domain, setDomain] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("All");
  const [showAll, setShowAll] = useState(mode === "all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyOut, setVerifyOut] = useState<Record<string, string>>({});
  const hydrated = useRef(false);

  const load = useCallback(
    async (opts?: { syncNames?: boolean }) => {
      setLoading(true);
      setError(null);
      const q = new URLSearchParams();
      if (hydrated.current || opts?.syncNames === false) {
        q.set("first", first);
        q.set("middle", middle);
        q.set("last", last);
        q.set("domain", domain);
      }
      const res = await fetch(`/api/prospects/${prospectId}/permutations?${q}`, {
        cache: "no-store",
      });
      setLoading(false);
      if (!res.ok) {
        setError("Could not build email combinations for this person.");
        return;
      }
      const data = (await res.json()) as PermutationBundle;
      setBundle(data);
      setSelected(new Set());
      if (opts?.syncNames !== false) {
        hydrated.current = true;
        setFirst(data.first);
        setMiddle(data.middle);
        setLast(data.last);
        setDomain(data.domain);
      }
    },
    [prospectId, first, middle, last, domain],
  );

  useEffect(() => {
    hydrated.current = false;
    setBundle(null);
    setVerifyOut({});
    setShowAll(mode === "all");
    setSearch("");
    setGroup("All");
    void load({ syncNames: true });
    // Load once when the panel opens or the mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prospectId, mode]);

  useEffect(() => {
    if (!hydrated.current) return;
    const t = setTimeout(() => void load({ syncNames: false }), 450);
    return () => clearTimeout(t);
  }, [first, middle, last, domain, load]);

  const visible = useMemo(() => {
    if (!bundle) return [];
    return bundle.permutations.filter((p) => {
      if (group !== "All" && p.group !== group) return false;
      if (search.trim() && !p.email.includes(search.trim().toLowerCase())) return false;
      if (mode === "enrich" && !showAll) {
        const orgBacked = bundle.permutations.some((row) => ORG_LABELS.has(row.label));
        if (orgBacked) return ORG_LABELS.has(p.label) || LIKELY_LABELS.has(p.label);
        return LIKELY_LABELS.has(p.label) || p.group === "Basics" || p.group === "Simple";
      }
      return true;
    });
  }, [bundle, group, search, mode, showAll]);

  const orgName = bundle?.organizationName || organizationName || "this organization";
  const person = [bundle?.first || first, bundle?.last || last].filter(Boolean).join(" ");

  async function saveEmails(emails: PermRow[]) {
    if (!emails.length) return;
    const res = await fetch(`/api/prospects/${prospectId}/permutations/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        emails: emails.map((e) => ({
          email: e.email,
          patternKey: e.patternKey,
          label: e.label,
        })),
      }),
    });
    if (!res.ok) {
      toast.error("Could not save");
      return;
    }
    toast.success(`Saved ${emails.length} address${emails.length === 1 ? "" : "es"}`);
    onSaved?.();
    await load({ syncNames: false });
  }

  async function rejectRow(row: PermRow) {
    const res = await fetch(`/api/prospects/${prospectId}/permutations/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: row.email, patternKey: row.patternKey }),
    });
    if (!res.ok) {
      toast.error("Could not reject");
      return;
    }
    toast.success("Rejected");
    await load({ syncNames: false });
  }

  async function verifyRows(emails: string[]) {
    if (!emails.length) return;
    const res = await fetch(`/api/prospects/${prospectId}/permutations/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emails }),
    });
    if (!res.ok) {
      toast.error("Verify failed");
      return;
    }
    const data = (await res.json()) as {
      results: Array<{ email: string; status: string }>;
    };
    const next: Record<string, string> = { ...verifyOut };
    for (const r of data.results) next[r.email] = r.status;
    setVerifyOut(next);
    toast.success(`Verified ${data.results.length}`);
  }

  function copyText(text: string) {
    void navigator.clipboard.writeText(text);
    toast.success("Copied");
  }

  function labelText(p: PermRow) {
    if (p.takenBy) return `Taken by ${p.takenBy}`;
    if (p.rejected) return "Rejected";
    if (p.savedOnProspect || p.label === "Already saved") return "Already saved";
    return p.label;
  }

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-table font-semibold">
          {mode === "all" ? "All email combinations" : "Possible emails"}
        </h3>
        <p className="mt-1 text-caption text-muted-foreground">
          {mode === "all"
            ? `Every combination for ${orgName}, built from ${person || "this person"} and the organization domain.`
            : `Combinations for ${person || "this person"} at ${orgName}, ranked with the patterns this organization already uses.`}
        </p>
      </div>

      {bundle?.permutations.some((p) => p.label === "Already saved" || p.savedOnProspect) ? (
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2">
          <p className="text-caption font-medium">Already saved</p>
          {bundle.permutations
            .filter((p) => p.label === "Already saved" || p.savedOnProspect)
            .map((p) => (
              <p key={p.email} className="mt-0.5 font-mono text-table">
                {p.email}
              </p>
            ))}
        </div>
      ) : null}

      {bundle?.best &&
      bundle.best.label !== "Already saved" &&
      !bundle.best.rejected &&
      !bundle.best.takenBy ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 dark:border-emerald-900 dark:bg-emerald-950/40">
          <p className="text-caption font-medium text-emerald-900 dark:text-emerald-100">Best guess</p>
          <p className="mt-0.5 font-mono text-table text-emerald-950 dark:text-emerald-50">
            {bundle.best.email}
          </p>
          <p className="mt-0.5 text-caption text-emerald-800 dark:text-emerald-200">
            {bundle.best.label}
            {bundle.best.labelDetail ? ` · ${bundle.best.labelDetail}` : ""}
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <label className="text-caption text-muted-foreground">
          First name
          <Input className="mt-1" value={first} onChange={(e) => setFirst(e.target.value)} />
        </label>
        <label className="text-caption text-muted-foreground">
          Last name
          <Input className="mt-1" value={last} onChange={(e) => setLast(e.target.value)} />
        </label>
        <label className="text-caption text-muted-foreground">
          Middle name
          <Input className="mt-1" value={middle} onChange={(e) => setMiddle(e.target.value)} />
        </label>
        <label className="text-caption text-muted-foreground">
          Domain
          {bundle?.domainOptions.length ? (
            <select
              className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              aria-label="Organization domain"
            >
              {bundle.domainOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          ) : (
            <Input
              className="mt-1"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="Domain"
            />
          )}
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          className="min-w-[10rem] flex-1"
          placeholder="Filter emails"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Filter emails"
        />
        <select
          className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          aria-label="Pattern group"
        >
          {PATTERN_GROUPS.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!bundle?.permutations.length}
          onClick={() => copyText(visible.map((p) => p.email).join("\n"))}
        >
          Copy list
        </Button>
      </div>

      {mode === "enrich" ? (
        <button
          type="button"
          className="text-caption font-medium text-primary hover:underline"
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll
            ? "Show organization matches only"
            : `Show all ${bundle?.count ?? ""} combinations`}
        </button>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-caption text-destructive">
          {error}
        </p>
      ) : null}

      {!loading && bundle && !bundle.domain ? (
        <p className="rounded-lg border border-border px-3 py-2 text-caption text-muted-foreground">
          Add an organization domain, website, or existing email so combinations can be built.
        </p>
      ) : null}

      <ul className="max-h-[28rem] overflow-y-auto rounded-lg border border-border">
        {loading ? (
          <li className="p-4 text-caption text-muted-foreground">Building combinations…</li>
        ) : visible.length === 0 ? (
          <li className="p-4 text-caption text-muted-foreground">No combinations match this filter.</li>
        ) : (
          visible.map((p) => (
            <li
              key={p.email}
              className={cn(
                "border-b border-border px-3 py-2.5 last:border-0",
                (p.rejected || p.takenBy) && "opacity-60",
              )}
            >
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selected.has(p.email)}
                  aria-label={`Select ${p.email}`}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(p.email);
                    else next.delete(p.email);
                    setSelected(next);
                  }}
                />
                <div className="min-w-0 flex-1">
                  <p className="break-all font-mono text-caption font-medium">{p.email}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>{p.group}</span>
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary">
                      {labelText(p)}
                      {!p.takenBy && !p.rejected && p.labelDetail ? ` · ${p.labelDetail}` : ""}
                    </span>
                    {verifyOut[p.email] ? <span>{verifyOut[p.email]}</span> : null}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Button type="button" size="sm" variant="ghost" onClick={() => copyText(p.email)}>
                      Copy
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void verifyRows([p.email])}>
                      Verify
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => void saveEmails([p])}>
                      Save
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void rejectRow(p)}>
                      Reject
                    </Button>
                  </div>
                </div>
              </div>
            </li>
          ))
        )}
      </ul>

      <p className="text-caption text-muted-foreground">
        {loading ? "Loading…" : `${visible.length} shown${bundle ? ` of ${bundle.count}` : ""}`}
      </p>

      {selected.size > 0 ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const pick = visible.filter((r) => selected.has(r.email));
              copyText(pick.map((p) => p.email).join("\n"));
            }}
          >
            Copy selected
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const pick = visible.filter((r) => selected.has(r.email));
              void verifyRows(pick.map((p) => p.email));
            }}
          >
            Verify selected
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              const pick = visible.filter((r) => selected.has(r.email));
              void saveEmails(pick);
            }}
          >
            Save selected ({selected.size})
          </Button>
        </div>
      ) : null}
    </div>
  );
}
