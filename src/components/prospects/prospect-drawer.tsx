"use client";

import { CandidateTable } from "@/components/email-intelligence/email-intelligence-panel";
import {
  ProspectEmailCombinationsPanel,
  type CombinationMode,
} from "@/components/prospects/prospect-permutations-dialog";
import { Avatar } from "@/components/avatar";
import { ResizableProspectSheet } from "@/components/prospects/resizable-prospect-sheet";
import type { ProspectRow } from "@/components/prospects/prospects-types";
import { StatusBadge } from "@/components/status-badge";
import { EmailStatusBadge } from "@/components/email-status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatRelativeTime } from "@/lib/relative-time";
import { PROVENANCE_LABEL } from "@/components/ui/status";
import type { EmailCandidate } from "@/modules/intelligence/candidates";
import type { ActivityType, ProspectEmailStatus, ProspectStatus } from "@prisma/client";
import { toast } from "@/lib/toast";
import {
  Check,
  Copy,
  MoreHorizontal,
  Pencil,
  Phone,
  Mail,
  Calendar,
  MessageSquare,
  Star,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePaidEnrichment } from "@/lib/use-paid-enrichment";
import { displayProspectNamePart } from "@/modules/imports/staging/normalize-row";
import { useCallback, useEffect, useRef, useState } from "react";

const EMAIL_ACCOUNT_KEY = "pip-last-email-account";

const LOG_TYPES: ActivityType[] = [
  "EMAIL_SENT",
  "EMAIL_RECEIVED",
  "CALL",
  "MEETING",
  "NOTE",
];

const STATUSES: ProspectStatus[] = [
  "NEW",
  "IN_PROGRESS",
  "CONTACTED",
  "REPLIED",
  "NOT_INTERESTED",
  "DO_NOT_CONTACT",
];

type Tab = "overview" | "emails" | "activity" | "history";

type EmailHistoryRow = {
  id: string;
  createdAt: string;
  provider: string;
  result: string;
  stage: string;
  subChecks: Record<string, boolean | null>;
  costCredits: number;
  score: number | null;
};

type EmailRow = {
  id: string;
  email: string;
  status: ProspectEmailStatus;
  source: string;
  provenance?: string;
  pattern: string | null;
  score: number | null;
  isPrimary: boolean;
  lastVerifiedAt?: string | null;
  nextVerifyAt?: string | null;
  stale?: boolean;
  verificationCount?: number;
  history?: EmailHistoryRow[];
};

async function emailAction(emailId: string, action: string) {
  await fetch(`/api/prospect-emails/${emailId}/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
}

async function checkEmail(emailId: string, force = false, paidEnrichment = true) {
  if (paidEnrichment) {
    const costRes = await fetch(`/api/prospect-emails/${emailId}/verify`);
    const cost = costRes.ok
      ? ((await costRes.json()) as { costCredits?: number; provider?: string })
      : { costCredits: 1 };
    if (
      !window.confirm(
        `Verify this address${cost.provider ? ` via ${cost.provider}` : ""} (${cost.costCredits ?? 1} credit)?`,
      )
    ) {
      return;
    }
  }
  await fetch(`/api/prospect-emails/${emailId}/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ force }),
  });
}

type ActivityRow = {
  id: string;
  type: ActivityType;
  subject: string | null;
  body: string | null;
  emailAccount: string | null;
  occurredAt: string;
  createdAt: string;
  user: { name: string };
  campaign: { name: string } | null;
};

type HistoryRow = {
  id: string;
  at: string;
  summary: string;
};

export function ProspectDrawer({
  prospectId,
  isAdmin,
  onClose,
  onUpdated,
}: {
  prospectId: string;
  isAdmin: boolean;
  onClose: () => void;
  onUpdated?: (row: ProspectRow) => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [row, setRow] = useState<ProspectRow | null>(null);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [campaigns, setCampaigns] = useState<{ id: string; name: string }[]>([]);
  const [showLogForm, setShowLogForm] = useState(false);
  const [emailCount, setEmailCount] = useState(0);
  const [activityCount, setActivityCount] = useState(0);
  const [historyCount, setHistoryCount] = useState(0);

  const load = useCallback(async () => {
    const res = await fetch(`/api/prospects/${prospectId}`);
    if (!res.ok) return;
    const data = (await res.json()) as { row: ProspectRow };
    setRow(data.row);
    onUpdated?.(data.row);
  }, [prospectId, onUpdated]);

  useEffect(() => {
    void load();
    void fetch("/api/prospects/lookups")
      .then((r) => r.json())
      .then((d) => {
        setUsers(d.users ?? []);
        setCampaigns(d.campaigns ?? []);
      });
    void fetch(`/api/prospects/${prospectId}/emails`)
      .then((r) => r.json())
      .then((d: { emails: unknown[] }) => setEmailCount(d.emails?.length ?? 0));
    void fetch(`/api/prospects/${prospectId}/activities`)
      .then((r) => r.json())
      .then((d: { items: unknown[] }) => setActivityCount(d.items?.length ?? 0));
    void fetch(`/api/prospects/${prospectId}/history`)
      .then((r) => r.json())
      .then((d: { entries: unknown[] }) => setHistoryCount(d.entries?.length ?? 0));
  }, [load, prospectId]);

  async function patch(changes: Record<string, unknown>) {
    if (!row) return;
    const res = await fetch(`/api/prospects/${prospectId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: row.version, changes }),
    });
    if (res.status === 409) {
      toast.conflict();
      const data = (await res.json()) as { row?: ProspectRow };
      if (data.row) {
        setRow(data.row);
        onUpdated?.(data.row);
      } else void load();
      return;
    }
    if (!res.ok) return;
    const data = (await res.json()) as { row: ProspectRow };
    setRow(data.row);
    onUpdated?.(data.row);
  }

  const title = row
    ? `${displayProspectNamePart(row.firstName)} ${displayProspectNamePart(row.lastName)}`.trim()
    : "Loading…";

  async function copyProspectLink() {
    const url = `${window.location.origin}/prospects?p=${prospectId}`;
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  }

  return (
    <ResizableProspectSheet open onOpenChange={(o) => !o && onClose()}>
      <header className="border-b border-border px-6 pb-3 pt-12">
        <div className="flex gap-4">
          {row ? <Avatar name={title} size="lg" /> : null}
          <div className="min-w-0 flex-1">
            <ProspectDrawerHeaderMeta row={row} title={title} isAdmin={isAdmin} users={users} onPatch={patch} />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" aria-label="More actions">
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void copyProspectLink()}>
                <Copy className="size-4" />
                Copy link
              </DropdownMenuItem>
              {isAdmin ? (
                <DropdownMenuItem
                  className="text-destructive"
                  onClick={() => void patch({ status: "DO_NOT_CONTACT" })}
                >
                  Mark do not contact
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <nav className="mt-4 flex gap-1 border-b border-border" aria-label="Prospect sections">
          {(
            [
              ["overview", "Overview", null],
              ["emails", "Emails", emailCount],
              ["activity", "Activity", activityCount],
              ["history", "History", historyCount],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              className={`border-b-2 px-3 py-2 text-table font-medium transition-colors ${
                tab === key
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => setTab(key)}
            >
              {label}
              {count != null && count > 0 ? (
                <span className="ml-1.5 font-tabular text-caption text-muted-foreground">
                  {count}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
      </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {tab === "overview" && row ? (
            <OverviewTab row={row} isAdmin={isAdmin} users={users} onPatch={patch} />
          ) : null}
          {tab === "emails" ? (
            <EmailsTab prospectId={prospectId} row={row} />
          ) : null}
          {tab === "activity" ? (
            <ActivityTab prospectId={prospectId} />
          ) : null}
          {tab === "history" ? <HistoryTab prospectId={prospectId} /> : null}
        </div>

        <footer className="border-t border-border p-4">
          <Button type="button" className="w-full" onClick={() => setShowLogForm(true)}>
            Log activity
          </Button>
        </footer>

      <Dialog open={showLogForm} onOpenChange={setShowLogForm}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log activity</DialogTitle>
          </DialogHeader>
          <LogActivityForm
            prospectId={prospectId}
            campaigns={campaigns}
            onDone={() => {
              setShowLogForm(false);
              void load();
              setTab("activity");
            }}
          />
        </DialogContent>
      </Dialog>
    </ResizableProspectSheet>
  );
}

function ProspectDrawerHeaderMeta({
  row,
  title,
  isAdmin,
  users,
  onPatch,
}: {
  row: ProspectRow | null;
  title: string;
  isAdmin: boolean;
  users: { id: string; name: string }[];
  onPatch: (c: Record<string, unknown>) => Promise<void>;
}) {
  if (!row) {
    return <h2 className="text-page-title">{title}</h2>;
  }
  return (
    <>
      <h2 className="text-page-title truncate">{title}</h2>
      <p className="mt-0.5 text-table text-muted-foreground">
        {row.title || "—"}
        {row.organizationId ? (
          <>
            {" · "}
            <Link
              href={`/organizations/${row.organizationId}`}
              className="text-primary hover:underline"
            >
              {row.organizationName}
            </Link>
          </>
        ) : row.organizationName ? (
          <> · {row.organizationName}</>
        ) : null}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <StatusBadge status={row.status} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {STATUSES.map((s) => (
              <DropdownMenuItem key={s} onClick={() => void onPatch({ status: s })}>
                <StatusBadge status={s} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {isAdmin ? (
          <select
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-caption"
            value={row.assignedToId ?? ""}
            onChange={(e) => void onPatch({ assignedToId: e.target.value || null })}
            aria-label="Assigned to"
          >
            <option value="">Unassigned</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-caption text-muted-foreground">
            {row.assignedToName ?? "Unassigned"}
          </span>
        )}
      </div>
    </>
  );
}

function OverviewTab({
  row,
  onPatch,
}: {
  row: ProspectRow;
  isAdmin: boolean;
  users: { id: string; name: string }[];
  onPatch: (c: Record<string, unknown>) => Promise<void>;
}) {
  const customEntries = Object.entries(row.customFields ?? {});
  const rawEntries = Object.entries(row.raw ?? {});

  return (
    <div className="space-y-6 text-table">
      <section>
        <h3 className="mb-2 text-caption font-medium text-muted-foreground">Person</h3>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <EditField label="First name" value={row.firstName} onSave={(v) => onPatch({ firstName: v })} />
          <EditField label="Last name" value={row.lastName} onSave={(v) => onPatch({ lastName: v })} />
          <EditField label="Title" value={row.title ?? ""} onSave={(v) => onPatch({ title: v || null })} />
          <ReadField label="Seniority" value={row.seniority} />
          <EditField label="Location" value={row.location ?? ""} onSave={(v) => onPatch({ location: v || null })} />
          <ReadField label="City" value={row.city} />
          <ReadField label="Country" value={row.country} />
          <ReadField label="LinkedIn label" value={row.linkedinLabel} />
        </dl>
      </section>
      <section>
        <h3 className="mb-2 text-caption font-medium text-muted-foreground">Organization</h3>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <OrgPicker label={row.organizationName ?? ""} onPick={(changes) => void onPatch(changes)} />
          <ReadField label="Industry" value={row.orgIndustry} />
          <ReadField label="Company size" value={row.orgSizeRange} />
          <ReadField label="Website" value={row.orgWebsite} />
        </dl>
      </section>
      <section>
        <h3 className="mb-2 text-caption font-medium text-muted-foreground">Event & outreach</h3>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ReadField label="Visit type" value={row.visitType} />
          <ReadField label="Publisher" value={row.isPublisher == null ? null : row.isPublisher ? "Yes" : "No"} />
          <ReadField label="Attendee" value={row.isAttendee == null ? null : row.isAttendee ? "Yes" : "No"} />
          <ReadField label="Campaign" value={row.campaignName} />
          <ReadField label="Initial channel" value={row.initialChannel} />
          <ReadField label="Email account" value={row.outreachEmailAccount} />
          <ReadField label="Source date" value={row.sourceDate} />
          <ReadField label="Detail 1" value={row.detail1} />
          <ReadField label="Detail 2" value={row.detail2} />
        </dl>
      </section>
      {customEntries.length ? (
        <section>
          <h3 className="mb-2 text-caption font-medium text-muted-foreground">Custom fields</h3>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {customEntries.map(([k, v]) => (
              <ReadField key={k} label={k} value={v == null ? null : String(v)} />
            ))}
          </dl>
        </section>
      ) : null}
      {rawEntries.length ? (
        <section>
          <h3 className="mb-2 text-caption font-medium text-muted-foreground">Extra data</h3>
          <dl className="space-y-2 rounded-lg border border-border p-3">
            {rawEntries.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2 text-caption">
                <span className="text-muted-foreground">{k}</span>
                <span className="text-right">{String(v)}</span>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      <section>
        <EditField label="Notes" value={row.notes ?? ""} multiline onSave={(v) => onPatch({ notes: v || null })} />
      </section>
    </div>
  );
}

function ReadField({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}

function OrgPicker({
  label,
  onPick,
}: {
  label: string;
  onPick: (c: Record<string, unknown>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(label);
  const [options, setOptions] = useState<
    { id: string; name: string; domain: string | null }[]
  >([]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      void fetch(`/api/organizations?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((d) => setOptions(d.organizations ?? []));
    }, 200);
    return () => clearTimeout(t);
  }, [q, open]);

  return (
    <p className="text-xs text-zinc-500">
      Organization
      <span className="mt-1 block text-sm text-zinc-900">{label || "—"}</span>
      <button
        type="button"
        className="mt-1 text-blue-600 underline"
        onClick={() => setOpen(!open)}
      >
        Change
      </button>
      {open ? (
        <div className="mt-2 rounded border border-zinc-200 p-2">
          <input
            className="w-full border-b border-zinc-100 px-1 py-1 text-sm"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <ul className="max-h-32 overflow-y-auto text-sm">
            {options.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  className="w-full py-1 text-left hover:bg-zinc-50"
                  onClick={() => {
                    void onPick({ organizationId: o.id });
                    setOpen(false);
                  }}
                >
                  {o.name}
                </button>
              </li>
            ))}
            {q.trim() ? (
              <li>
                <button
                  type="button"
                  className="w-full py-1 text-left text-emerald-800"
                  onClick={() => {
                    void onPick({ newOrganizationName: q.trim() });
                    setOpen(false);
                  }}
                >
                  Create “{q.trim()}”
                </button>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </p>
  );
}

function EditField({
  label,
  value,
  multiline,
  onSave,
}: {
  label: string;
  value: string;
  multiline?: boolean;
  onSave: (v: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const [editing, setEditing] = useState(false);

  return (
    <EditFieldWrapper label={label} editing={editing} onStartEdit={() => setEditing(true)}>
      {multiline ? (
        <textarea
          className="mt-1 w-full rounded-lg border border-input bg-transparent px-2 py-1.5 text-table"
          rows={3}
          value={draft}
          readOnly={!editing}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (editing && draft !== value) void onSave(draft);
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && editing) {
              e.preventDefault();
              if (draft !== value) void onSave(draft);
              setEditing(false);
            }
          }}
        />
      ) : (
        <input
          className="mt-1 w-full rounded-lg border border-input bg-transparent px-2 py-1.5 text-table"
          value={draft}
          readOnly={!editing}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (editing && draft !== value) void onSave(draft);
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && editing) {
              if (draft !== value) void onSave(draft);
              setEditing(false);
            }
          }}
        />
      )}
    </EditFieldWrapper>
  );
}

function EditFieldWrapper({
  label,
  editing,
  onStartEdit,
  children,
}: {
  label: string;
  editing: boolean;
  onStartEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="group">
      <dt className="flex items-center justify-between text-caption font-medium text-muted-foreground">
        {label}
        {!editing ? (
          <button
            type="button"
            className="opacity-0 group-hover:opacity-100"
            aria-label={`Edit ${label}`}
            onClick={onStartEdit}
          >
            <Pencil className="size-3.5" />
          </button>
        ) : null}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

const VERIFIED_STATUSES = new Set(["VALID", "CONFIRMED"]);

function EmailsTab({
  prospectId,
  row,
}: {
  prospectId: string;
  row: ProspectRow | null;
}) {
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [emailsLoaded, setEmailsLoaded] = useState(false);
  const [comboMode, setComboMode] = useState<CombinationMode | null>(null);
  const [findNote, setFindNote] = useState<string | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [storedCandidates, setStoredCandidates] = useState<EmailCandidate[]>([]);
  const paidEnrichment = usePaidEnrichment();

  const reload = useCallback(() => {
    void fetch(`/api/prospects/${prospectId}/emails`)
      .then((r) => r.json())
      .then((d: { emails: EmailRow[] }) => {
        setEmails(d.emails ?? []);
        setEmailsLoaded(true);
      });
    void fetch(`/api/prospects/${prospectId}/candidates`)
      .then((r) => r.json())
      .then((d: { candidates: EmailCandidate[] }) => setStoredCandidates(d.candidates ?? []));
  }, [prospectId]);

  useEffect(() => {
    reload();
  }, [reload]);

  const mailVerified =
    emails.length > 0 && emails.every((e) => VERIFIED_STATUSES.has(e.status));

  function openEnrich() {
    setFindNote(null);
    setComboMode("enrich");
  }

  function openFindEmail() {
    if (mailVerified) {
      setComboMode(null);
      setFindNote("This address is already verified.");
      return;
    }
    setFindNote(null);
    setComboMode("all");
  }

  async function saveCandidate(c: EmailCandidate) {
    if (c.id) {
      await fetch(`/api/email-intelligence/candidates/${c.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "select" }),
      });
    } else {
      await fetch("/api/email-intelligence/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prospectId,
          email: c.email,
          pattern: c.pattern,
          score: c.score,
        }),
      });
    }
    reload();
  }

  const proposed = storedCandidates.filter((c) => c.status === "PROPOSED" || c.status === "SELECTED");

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-muted/30 p-3">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={comboMode === "all" ? "default" : "outline"}
            size="sm"
            disabled={!row}
            onClick={openFindEmail}
          >
            Find email
          </Button>
          <Button
            type="button"
            size="sm"
            variant={comboMode === "enrich" ? "default" : "secondary"}
            disabled={!row}
            onClick={openEnrich}
          >
            Enrich
          </Button>
        </div>
        <p className="mt-2 text-caption text-muted-foreground">
          Enrich shows likely addresses from this organization and this person. Find email lists every combination when the saved address is not verified.
        </p>
        {findNote ? <p className="mt-2 text-caption text-foreground">{findNote}</p> : null}
      </div>

      {comboMode ? (
        <ProspectEmailCombinationsPanel
          prospectId={prospectId}
          mode={comboMode}
          organizationName={row?.organizationName}
          onSaved={reload}
        />
      ) : null}

      {proposed.length ? (
        <div className="space-y-2">
          <p className="text-caption font-medium text-muted-foreground">Saved candidates</p>
          <CandidateTable compact candidates={proposed} onSave={(c) => void saveCandidate(c)} />
        </div>
      ) : null}

      <div className="space-y-3">
        <p className="text-caption font-medium text-muted-foreground">
          Saved addresses{emails.length ? ` · ${emails.length}` : ""}
        </p>
        {emailsLoaded && emails.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-caption text-muted-foreground">
            No email saved yet. Use Enrich or Find email to see combinations for this organization.
          </p>
        ) : null}
        {emails.map((e) => (
          <div
            key={e.id}
            className="rounded-xl border border-border bg-background p-3 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1 font-mono text-table font-medium">
                  {e.isPrimary ? (
                    <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-400" aria-label="Primary" />
                  ) : null}
                  {e.email}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <EmailStatusBadge status={e.status} />
                  <span className="rounded-md bg-muted px-2 py-0.5 text-caption">
                    {e.provenance
                      ? provenanceLabel(e)
                      : e.source}
                  </span>
                  {e.stale ? (
                    <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-caption text-amber-800 dark:text-amber-300">
                      Stale
                    </span>
                  ) : null}
                </div>
                {e.lastVerifiedAt ? (
                  <p className="mt-1 text-caption text-muted-foreground">
                    Last verified {formatRelativeTime(e.lastVerifiedAt)}
                  </p>
                ) : null}
              </div>
              {e.score != null ? (
                <div className="text-right text-caption">
                  <div className="font-tabular font-semibold">{e.score}</div>
                  <ScoreMeter score={e.score} />
                </div>
              ) : null}
            </div>
            {e.pattern ? (
              <p className="mt-2 text-caption text-muted-foreground">Pattern: {e.pattern}</p>
            ) : null}
            {e.status === "ACCEPT_ALL" ? (
              <p className="mt-2 text-caption text-amber-800 dark:text-amber-300">
                Server accepts all addresses — this can&apos;t be confirmed before sending.
                {e.score != null ? ` Pattern evidence: ${Math.round(e.score)}/100.` : ""}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void checkEmail(e.id, e.status === "ACCEPT_ALL", paidEnrichment === true).then(reload)
                }
              >
                Verify
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void emailAction(e.id, "confirm").then(reload)}>
                Confirm
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void emailAction(e.id, "bounced").then(reload)}>
                Mark bounced
              </Button>
              {!e.isPrimary ? (
                <Button type="button" size="sm" variant="secondary" onClick={() => void emailAction(e.id, "primary").then(reload)}>
                  Set primary
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setOpenHistory(openHistory === e.id ? null : e.id)}
              >
                History
              </Button>
            </div>
            {openHistory === e.id ? (
              <ul className="mt-3 space-y-2 border-t border-border pt-2 text-caption">
                {(e.history ?? []).length ? (
                  (e.history ?? []).map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground">{formatRelativeTime(h.createdAt)}</span>
                      <span>{h.provider}</span>
                      <EmailStatusBadge status={h.result as ProspectEmailStatus} />
                      <SubCheckIcons checks={h.subChecks} />
                      <span className="font-tabular text-muted-foreground">{h.costCredits} cr</span>
                    </li>
                  ))
                ) : (
                  <li className="text-muted-foreground">No verification attempts yet.</li>
                )}
              </ul>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function provenanceLabel(e: EmailRow): string {
  if (e.provenance === "PROVIDER_FOUND") {
    const provider = e.history?.find((h) => h.stage === "PROVIDER")?.provider;
    return provider ? `Provider: ${provider}` : "Provider";
  }
  return PROVENANCE_LABEL[e.provenance ?? ""] ?? e.provenance ?? e.source;
}

function SubCheckIcons({ checks }: { checks: Record<string, boolean | null> }) {
  const keys = ["syntax", "mx", "mailboxExists", "acceptAll", "disposable", "role"];
  return (
    <span className="inline-flex gap-0.5">
      {keys.map((k) => {
        const v = checks[k];
        if (v == null) return null;
        return v ? (
          <Check key={k} className="size-3 text-emerald-600" aria-label={k} />
        ) : (
          <X key={k} className="size-3 text-red-500" aria-label={k} />
        );
      })}
    </span>
  );
}

function ScoreMeter({ score }: { score: number }) {
  const pct = Math.min(100, Math.max(0, score));
  return (
    <div className="mt-1 h-1 w-16 overflow-hidden rounded-full bg-muted">
      <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
    </div>
  );
}

function activityIcon(type: ActivityType) {
  switch (type) {
    case "EMAIL_SENT":
    case "EMAIL_RECEIVED":
      return Mail;
    case "CALL":
      return Phone;
    case "MEETING":
      return Calendar;
    default:
      return MessageSquare;
  }
}

function ActivityTab({ prospectId }: { prospectId: string }) {
  const [items, setItems] = useState<ActivityRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const sentinelRef = useRef<HTMLLIElement>(null);

  const loadMore = useCallback(async () => {
    if (loading || !cursor) return;
    setLoading(true);
    const qs = `?cursor=${encodeURIComponent(cursor)}`;
    const res = await fetch(`/api/prospects/${prospectId}/activities${qs}`);
    const data = (await res.json()) as {
      items: ActivityRow[];
      nextCursor: string | null;
    };
    setItems((prev) => [...prev, ...data.items]);
    setCursor(data.nextCursor);
    setLoading(false);
  }, [cursor, loading, prospectId]);

  useEffect(() => {
    setItems([]);
    setCursor(null);
    void (async () => {
      setLoading(true);
      const res = await fetch(`/api/prospects/${prospectId}/activities`);
      const data = (await res.json()) as {
        items: ActivityRow[];
        nextCursor: string | null;
      };
      setItems(data.items);
      setCursor(data.nextCursor);
      setLoading(false);
    })();
  }, [prospectId]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !cursor) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { root: null, rootMargin: "120px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [cursor, loadMore]);

  return (
    <ul className="relative space-y-4 border-l border-border pl-4 text-table">
      {items.map((a) => {
        const Icon = activityIcon(a.type);
        return (
          <li key={a.id} className="relative">
            <span className="absolute -left-[21px] flex size-8 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Icon className="size-3.5" />
            </span>
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">{a.type.replace(/_/g, " ")}</p>
              <span className="shrink-0 text-caption text-muted-foreground">
                {formatRelativeTime(a.occurredAt)}
              </span>
            </div>
            <p className="mt-0.5 flex items-center gap-2 text-caption text-muted-foreground">
              <Avatar name={a.user.name} size="sm" />
              {a.user.name}
              {a.campaign ? (
                <span className="rounded-md bg-muted px-1.5 py-0.5">{a.campaign.name}</span>
              ) : null}
            </p>
            {a.subject ? <p className="mt-1 text-table">{a.subject}</p> : null}
            {a.body ? <ActivityBody body={a.body} /> : null}
          </li>
        );
      })}
      {cursor ? (
        <li ref={sentinelRef} className="py-2 text-center text-xs text-zinc-400">
          {loading ? "Loading…" : "Scroll for more"}
        </li>
      ) : null}
    </ul>
  );
}

type AssignmentEntry = { id: string; summary: string; startedAt: string };

function HistoryTab({ prospectId }: { prospectId: string }) {
  const [entries, setEntries] = useState<HistoryRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);

  useEffect(() => {
    void fetch(`/api/prospects/${prospectId}/assignments`).then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as { entries: AssignmentEntry[] };
      setAssignments(data.entries);
    });
  }, [prospectId]);

  useEffect(() => {
    void fetch(`/api/prospects/${prospectId}/history`).then(async (res) => {
      const data = (await res.json()) as {
        entries: HistoryRow[];
        nextCursor: string | null;
      };
      setEntries(data.entries);
      setCursor(data.nextCursor);
    });
  }, [prospectId]);

  async function loadMore() {
    if (!cursor) return;
    const res = await fetch(
      `/api/prospects/${prospectId}/history?cursor=${encodeURIComponent(cursor)}`,
    );
    const data = (await res.json()) as {
      entries: HistoryRow[];
      nextCursor: string | null;
    };
    setEntries((p) => [...p, ...data.entries]);
    setCursor(data.nextCursor);
  }

  return (
    <div className="space-y-6">
      {assignments.length ? (
        <section>
          <h3 className="text-caption font-medium uppercase text-muted-foreground">
            Ownership
          </h3>
          <ul className="mt-2 space-y-2 text-table">
            {assignments.map((a) => (
              <li key={a.id} className="border-b border-border pb-2">
                <p className="text-foreground">{a.summary}</p>
                <p className="mt-0.5 text-caption text-muted-foreground">
                  {formatRelativeTime(a.startedAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    <ul className="space-y-3 text-table">
      {entries.map((e) => (
        <li key={e.id} className="border-b border-border pb-2">
          <p className="text-foreground">{e.summary}</p>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {formatRelativeTime(e.at)}
          </p>
        </li>
      ))}
      {cursor ? (
        <button
          type="button"
          className="text-xs text-blue-700 underline"
          onClick={() => void loadMore()}
        >
          Load more
        </button>
      ) : null}
    </ul>
    </div>
  );
}

function LogActivityForm({
  prospectId,
  campaigns,
  onDone,
}: {
  prospectId: string;
  campaigns: { id: string; name: string }[];
  onDone: () => void;
}) {
  const [type, setType] = useState<ActivityType>("NOTE");
  const [campaignId, setCampaignId] = useState("");
  const [emailAccount, setEmailAccount] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [occurredAt, setOccurredAt] = useState(() => localDatetime());

  useEffect(() => {
    try {
      const saved = localStorage.getItem(EMAIL_ACCOUNT_KEY);
      if (saved) setEmailAccount(saved);
    } catch {
      // ignore
    }
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (emailAccount) {
        localStorage.setItem(EMAIL_ACCOUNT_KEY, emailAccount);
      }
    } catch {
      // ignore
    }
    const res = await fetch(`/api/prospects/${prospectId}/activities`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type,
        campaignId: campaignId || null,
        emailAccount: emailAccount || null,
        subject: subject || null,
        body: body || null,
        occurredAt: new Date(occurredAt).toISOString(),
      }),
    });
    if (res.ok) onDone();
  }

  return (
    <form className="space-y-3 text-table" onSubmit={(e) => void submit(e)}>
      <div className="flex flex-wrap gap-1 rounded-lg border border-border p-1">
        {LOG_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            className={`rounded-md px-2 py-1 text-caption font-medium ${
              type === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
            }`}
            onClick={() => setType(t)}
          >
            {t.replace(/_/g, " ")}
          </button>
        ))}
      </div>
      <select
        className="w-full rounded border px-2 py-1"
        value={campaignId}
        onChange={(e) => setCampaignId(e.target.value)}
      >
        <option value="">Campaign (optional)</option>
        {campaigns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <input
        className="w-full rounded border px-2 py-1"
        placeholder="Email account used"
        value={emailAccount}
        onChange={(e) => setEmailAccount(e.target.value)}
      />
      <input
        className="w-full rounded border px-2 py-1"
        placeholder="Subject"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
      />
      <textarea
        className="w-full rounded border px-2 py-1"
        placeholder="Summary"
        rows={2}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <label className="block">
        Occurred at
        <input
          type="datetime-local"
          className="mt-1 w-full rounded border px-2 py-1"
          value={occurredAt}
          onChange={(e) => setOccurredAt(e.target.value)}
        />
      </label>
      <Button type="submit" className="w-full">
        Save activity
      </Button>
    </form>
  );
}

function ActivityBody({ body }: { body: string }) {
  const [open, setOpen] = useState(body.length < 120);
  if (open) {
    return (
      <p className="mt-1 text-caption text-muted-foreground whitespace-pre-wrap">{body}</p>
    );
  }
  return (
    <button
      type="button"
      className="mt-1 text-left text-caption text-primary hover:underline"
      onClick={() => setOpen(true)}
    >
      {body.slice(0, 120)}…
    </button>
  );
}

function localDatetime(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
