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

type PermRow = {
  email: string;
  patternKey: string;
  template: string;
  group: string;
  label: string;
  labelDetail?: string;
  takenBy?: string | null;
  rejected?: boolean;
};

type Bundle = {
  first: string;
  middle: string;
  last: string;
  domain: string;
  domainOptions: string[];
  count: number;
  best: PermRow | null;
  permutations: PermRow[];
};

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
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [first, setFirst] = useState("");
  const [middle, setMiddle] = useState("");
  const [last, setLast] = useState("");
  const [domain, setDomain] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("All");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [verifyOut, setVerifyOut] = useState<Record<string, string>>({});
  const hydrated = useRef(false);

  const load = useCallback(
    async (opts?: { syncNames?: boolean }) => {
      setLoading(true);
      const q = new URLSearchParams();
      if (hydrated.current || opts?.syncNames === false) {
        q.set("first", first);
        q.set("middle", middle);
        q.set("last", last);
        q.set("domain", domain);
      }
      const res = await fetch(
        `/api/prospects/${prospectId}/permutations?${q}`,
        { cache: "no-store" },
      );
      setLoading(false);
      if (!res.ok) return;
      const data = (await res.json()) as Bundle;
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
    if (!open) {
      hydrated.current = false;
      setBundle(null);
      setVerifyOut({});
      return;
    }
    void load({ syncNames: true });
  }, [open, prospectId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !hydrated.current) return;
    const t = setTimeout(() => void load({ syncNames: false }), 450);
    return () => clearTimeout(t);
  }, [first, middle, last, domain, open, load]);

  const rows = useMemo(() => {
    if (!bundle) return [];
    return bundle.permutations.filter((p) => {
      if (group !== "All" && p.group !== group) return false;
      if (search.trim() && !p.email.includes(search.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [bundle, group, search]);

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
    toast.success(`Saved ${emails.length} address(es)`);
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

  function exportCsv(picks: PermRow[]) {
    const header = "email,template,group,label";
    const lines = picks.map(
      (p) =>
        `${p.email},${p.template},${p.group},"${p.label}${p.labelDetail ? ` (${p.labelDetail})` : ""}"`,
    );
    copyText([header, ...lines].join("\n"));
  }

  function labelText(p: PermRow) {
    if (p.takenBy) return `Taken by ${p.takenBy}`;
    if (p.rejected) return "Rejected";
    return p.label;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            All possible emails ({bundle?.count ?? "…"})
          </DialogTitle>
        </DialogHeader>

        {bundle?.best ? <BestGuessCard row={bundle.best} /> : null}

        <div className="grid gap-2 sm:grid-cols-4">
          <Input value={first} onChange={(e) => setFirst(e.target.value)} placeholder="First" />
          <Input value={middle} onChange={(e) => setMiddle(e.target.value)} placeholder="Middle" />
          <Input value={last} onChange={(e) => setLast(e.target.value)} placeholder="Last" />
          {bundle?.domainOptions.length ? (
            <select
              className="rounded-md border border-border bg-background px-2 text-sm"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
            >
              {bundle.domainOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          ) : (
            <Input
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="Domain"
            />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            className="max-w-xs"
            placeholder="Filter emails…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="rounded-md border border-border bg-background px-2 text-sm"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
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
            onClick={() => copyText(bundle?.permutations.map((p) => p.email).join("\n") ?? "")}
          >
            Copy all
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              copyText(bundle?.permutations.map((p) => p.email).join(", ") ?? "")
            }
          >
            Copy comma-separated
          </Button>
        </div>

        <ul className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border text-sm">
          {loading ? (
            <li className="p-4 text-muted-foreground">Loading…</li>
          ) : (
            rows.map((p) => (
              <li
                key={p.email}
                className={cn(
                  "flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 last:border-0",
                  (p.rejected || p.takenBy) && "opacity-50",
                )}
              >
                <input
                  type="checkbox"
                  checked={selected.has(p.email)}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(p.email);
                    else next.delete(p.email);
                    setSelected(next);
                  }}
                />
                <code className="text-xs">{p.email}</code>
                <span className="rounded bg-muted px-1 text-[10px]">{p.template}</span>
                <span className="text-[10px] text-muted-foreground">{p.group}</span>
                <span className="rounded bg-primary/10 px-1.5 text-[10px] text-primary">
                  {labelText(p)}
                  {!p.takenBy && !p.rejected && p.labelDetail ? ` · ${p.labelDetail}` : ""}
                </span>
                {verifyOut[p.email] ? (
                  <span className="text-[10px] text-muted-foreground">{verifyOut[p.email]}</span>
                ) : null}
                <span className="ml-auto flex flex-wrap gap-1">
                  <Button type="button" size="sm" variant="ghost" onClick={() => copyText(p.email)}>
                    Copy
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void verifyRows([p.email])}>
                    Verify
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void saveEmails([p])}>
                    Save
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void rejectRow(p)}>
                    Reject
                  </Button>
                </span>
              </li>
            ))
          )}
        </ul>

        {selected.size > 0 ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const pick = rows.filter((r) => selected.has(r.email));
                copyText(pick.map((p) => p.email).join("\n"));
              }}
            >
              Copy selected
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const pick = rows.filter((r) => selected.has(r.email));
                void verifyRows(pick.map((p) => p.email));
              }}
            >
              Verify selected
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => exportCsv(rows.filter((r) => selected.has(r.email)))}
            >
              Export CSV
            </Button>
            <Button
              type="button"
              onClick={() => {
                const pick = rows.filter((r) => selected.has(r.email));
                void saveEmails(pick);
              }}
            >
              Save selected ({selected.size})
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function BestGuessCard({ row }: { row: PermRow }) {
  return (
    <p className="rounded-md border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
      Best guess: <code className="font-mono">{row.email}</code> — {row.label}
      {row.labelDetail ? ` (${row.labelDetail})` : ""}
    </p>
  );
}