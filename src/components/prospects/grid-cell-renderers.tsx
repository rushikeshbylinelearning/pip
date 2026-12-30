"use client";

import { Avatar } from "@/components/avatar";
import { EmailStatusBadge } from "@/components/email-status-badge";
import { StatusBadge } from "@/components/status-badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { formatFullDate, formatRelativeTime } from "@/lib/relative-time";
import { cn } from "@/lib/utils";
import type { ProspectEmailStatus, ProspectStatus } from "@prisma/client";
import type { ICellRendererParams } from "ag-grid-community";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useState } from "react";
import { displayProspectNamePart } from "@/modules/imports/staging/normalize-row";
import type { ProspectRow } from "./prospects-types";

function domainFromEmail(email: string | null | undefined): string | null {
  if (!email || !email.includes("@")) return null;
  return email.split("@")[1]?.toLowerCase() ?? null;
}

export function NameCellRenderer(p: ICellRendererParams<ProspectRow>) {
  const row = p.data;
  if (!row) return null;
  const name = `${displayProspectNamePart(row.firstName)} ${displayProspectNamePart(row.lastName)}`.trim();
  return (
    <div className="flex h-full items-center gap-2">
      <Avatar name={name} size="sm" />
      <span className="truncate font-semibold text-foreground">{name}</span>
    </div>
  );
}

export function OrganizationCellRenderer(p: ICellRendererParams<ProspectRow>) {
  const row = p.data;
  if (!row?.organizationName) {
    return <span className="text-muted-foreground">—</span>;
  }
  const domain = domainFromEmail(row.email);
  const initial = row.organizationName.trim().charAt(0).toUpperCase();

  return (
    <div className="flex h-full items-center gap-2">
      {domain ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`}
          alt=""
          width={16}
          height={16}
          className="size-4 shrink-0 rounded-sm"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      ) : (
        <span
          className="flex size-4 shrink-0 items-center justify-center rounded-sm bg-muted text-[9px] font-bold text-muted-foreground"
          aria-hidden
        >
          {initial}
        </span>
      )}
      <span className="truncate">{row.organizationName}</span>
    </div>
  );
}

export function EmailCellRenderer(p: ICellRendererParams<ProspectRow>) {
  const email = p.value as string | null;
  if (!email) return <span className="text-muted-foreground">—</span>;
  return <EmailCopyCell email={email} />;
}

function EmailCopyCell({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group flex h-full items-center gap-1">
      <span className="truncate font-tabular text-table">{email}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 shrink-0 opacity-0 group-hover:opacity-100"
        aria-label="Copy email"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void navigator.clipboard.writeText(email).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
      </Button>
    </div>
  );
}

export function EmailStatusCellRenderer(p: ICellRendererParams<ProspectRow>) {
  const v = p.value as ProspectEmailStatus | null;
  if (!v) return <span className="text-muted-foreground">—</span>;
  return <EmailStatusBadge status={v} />;
}

export function StatusCellRenderer(p: ICellRendererParams<ProspectRow>) {
  const v = p.value as ProspectStatus;
  if (!v) return null;
  return <StatusBadge status={v} />;
}

export function AssignedToCellRenderer(p: ICellRendererParams<ProspectRow>) {
  const row = p.data;
  if (!row?.assignedToName) return <span className="text-muted-foreground">—</span>;
  const first = row.assignedToName.split(/\s+/)[0] ?? row.assignedToName;
  return (
    <div className="flex h-full items-center gap-2">
      <Avatar name={row.assignedToName} size="sm" />
      <span className="truncate">{first}</span>
    </div>
  );
}

export function LinkedInCellRenderer(p: ICellRendererParams<ProspectRow>) {
  const value = p.value as string | null;
  if (!value) return null;
  const href = value.startsWith("http") ? value : `https://${value}`;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-8"
      aria-label="Open LinkedIn profile"
      asChild
    >
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
        <ExternalLink className="size-4 text-muted-foreground" />
      </a>
    </Button>
  );
}

export function RelativeDateCellRenderer(p: ICellRendererParams<ProspectRow>) {
  const iso = p.value as string | null;
  const rel = formatRelativeTime(iso);
  const full = formatFullDate(iso);
  if (!iso) return <span className="text-muted-foreground">—</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="font-tabular cursor-default text-table">{rel}</span>
      </TooltipTrigger>
      <TooltipContent>{full}</TooltipContent>
    </Tooltip>
  );
}

export function gridCellWrapper(className?: string) {
  return cn("flex h-full w-full items-center px-0", className);
}