"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ProspectStatus } from "@prisma/client";
import { X } from "lucide-react";

const PROSPECT_STATUSES: ProspectStatus[] = [
  "NEW",
  "IN_PROGRESS",
  "CONTACTED",
  "REPLIED",
  "NOT_INTERESTED",
  "DO_NOT_CONTACT",
];

type Props = {
  selectedCount: number;
  effectiveCount: number;
  bulkScope: "selection" | "filter";
  isAdmin: boolean;
  users: { id: string; name: string }[];
  campaigns: { id: string; name: string }[];
  onClose: () => void;
  onSelectAllFilter: () => void;
  onClearScope: () => void;
  onBulk: (action: string, value: string | undefined, title: string, count: number) => void;
  onFindEmails: () => void;
  onCheckEmails: () => void;
  onEnrich: () => void;
  onExport?: () => void;
};

export function ProspectsBulkBar({
  selectedCount,
  effectiveCount,
  bulkScope,
  isAdmin,
  users,
  campaigns,
  onClose,
  onSelectAllFilter,
  onClearScope,
  onBulk,
  onFindEmails,
  onCheckEmails,
  onEnrich,
  onExport,
}: Props) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-full bg-zinc-900 px-4 py-2.5 text-sm text-white shadow-lg dark:bg-zinc-950">
        <span className="font-tabular font-medium">
          {effectiveCount.toLocaleString()} selected
        </span>
        {bulkScope === "selection" && selectedCount > 0 ? (
          <Button
            type="button"
            variant="link"
            className="h-auto p-0 text-zinc-300 hover:text-white"
            onClick={() => void onSelectAllFilter()}
          >
            Select all matching
          </Button>
        ) : bulkScope === "filter" ? (
          <Button
            type="button"
            variant="link"
            className="h-auto p-0 text-zinc-300 hover:text-white"
            onClick={onClearScope}
          >
            Selection only
          </Button>
        ) : null}

        <span className="hidden h-4 w-px bg-zinc-600 sm:inline" aria-hidden />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
            >
              Assign
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {users.map((u) => (
              <DropdownMenuItem
                key={u.id}
                onClick={() =>
                  onBulk("assign", u.id, `Assign ${effectiveCount} prospects?`, effectiveCount)
                }
              >
                {u.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
            >
              Set status
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {PROSPECT_STATUSES.map((s) => (
              <DropdownMenuItem
                key={s}
                onClick={() =>
                  onBulk(
                    "set_status",
                    s,
                    `Set status to ${s.replace(/_/g, " ").toLowerCase()}?`,
                    effectiveCount,
                  )
                }
              >
                {s.replace(/_/g, " ")}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
            >
              Add to campaign
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {campaigns.map((c) => (
              <DropdownMenuItem
                key={c.id}
                onClick={() =>
                  onBulk(
                    "add_campaign",
                    c.id,
                    `Add ${effectiveCount} to campaign?`,
                    effectiveCount,
                  )
                }
              >
                {c.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
          onClick={onFindEmails}
        >
          Find emails
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
          onClick={onCheckEmails}
        >
          Check emails
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
          onClick={onEnrich}
        >
          Enrich
        </Button>

        {onExport ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-8 rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
            onClick={onExport}
          >
            Export
          </Button>
        ) : null}

        {isAdmin ? (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="h-8 rounded-full"
            onClick={() =>
              onBulk(
                "soft_delete",
                undefined,
                `Delete ${effectiveCount} prospects?`,
                effectiveCount,
              )
            }
          >
            Delete
          </Button>
        ) : null}

        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8 rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white"
          aria-label="Clear selection"
          onClick={onClose}
        >
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );
}