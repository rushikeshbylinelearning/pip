"use client";

import { DataToolbar, FilterChip } from "@/components/data-toolbar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ProspectEmailStatus, ProspectStatus } from "@prisma/client";
import { ChevronDown, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FilterLookups, GridFiltersState } from "./prospects-types";

const SAVED_VIEWS_KEY = "pip-prospects-saved-views";

export type SavedView = {
  id: string;
  name: string;
  filters: GridFiltersState;
};

const PRESET_VIEWS: { id: string; name: string; apply: (userId?: string) => Partial<GridFiltersState> }[] = [
  { id: "all", name: "All prospects", apply: () => ({}) },
  {
    id: "mine",
    name: "My prospects",
    apply: (userId) => ({ assignedToId: userId ?? "" }),
  },
  {
    id: "no-email",
    name: "No email",
    apply: () => ({ emailStatus: "UNVERIFIED" as ProspectEmailStatus }),
  },
  {
    id: "verified",
    name: "Verified",
    apply: () => ({ emailStatus: "VALID" as ProspectEmailStatus }),
  },
];

function loadSavedViews(): SavedView[] {
  try {
    const raw = localStorage.getItem(SAVED_VIEWS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as SavedView[];
  } catch {
    return [];
  }
}

function persistSavedViews(views: SavedView[]) {
  try {
    localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(views));
  } catch {
    // ignore
  }
}

type Props = {
  filters: GridFiltersState;
  onFiltersChange: (next: GridFiltersState) => void;
  lookups: FilterLookups | null;
  currentUserId?: string;
  fixedCampaignId?: string;
  density: "compact" | "default" | "comfortable";
  onDensityChange: (d: "compact" | "default" | "comfortable") => void;
};

export function ProspectsToolbar({
  filters,
  onFiltersChange,
  lookups,
  currentUserId,
  fixedCampaignId,
  density,
  onDensityChange,
}: Props) {
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [viewId, setViewId] = useState("all");

  useEffect(() => {
    setSavedViews(loadSavedViews());
  }, []);

  const activeChips = useMemo(() => {
    const chips: { key: keyof GridFiltersState; label: string; value: string }[] = [];
    if (filters.status) {
      chips.push({ key: "status", label: "Status", value: filters.status });
    }
    if (filters.emailStatus) {
      chips.push({ key: "emailStatus", label: "Email", value: filters.emailStatus });
    }
    if (filters.verificationStale) {
      chips.push({ key: "verificationStale", label: "Verification", value: "stale" });
    }
    if (filters.assignedToId) {
      const name =
        lookups?.users.find((u) => u.id === filters.assignedToId)?.name ?? filters.assignedToId;
      chips.push({ key: "assignedToId", label: "Assigned", value: name });
    }
    if (filters.previouslyAssignedToId) {
      const name =
        lookups?.users.find((u) => u.id === filters.previouslyAssignedToId)?.name ??
        filters.previouslyAssignedToId;
      chips.push({
        key: "previouslyAssignedToId",
        label: "Previously assigned",
        value: name,
      });
    }
    if (filters.campaignId && !fixedCampaignId) {
      const name =
        lookups?.campaigns.find((c) => c.id === filters.campaignId)?.name ?? filters.campaignId;
      chips.push({ key: "campaignId", label: "Campaign", value: name });
    }
    if (filters.organizationId) {
      chips.push({
        key: "organizationId",
        label: "Organization",
        value: filters.organizationName || filters.organizationId,
      });
    }
    if (filters.importId) {
      const name =
        lookups?.imports.find((i) => i.id === filters.importId)?.name ?? filters.importId;
      chips.push({ key: "importId", label: "Import", value: name });
    }
    if (filters.noActivityDays) {
      chips.push({
        key: "noActivityDays",
        label: "Inactive",
        value: `${filters.noActivityDays}d+`,
      });
    }
    return chips;
  }, [filters, lookups, fixedCampaignId]);

  const clearAll = useCallback(() => {
    onFiltersChange({
      q: filters.q,
      status: "",
      emailStatus: "",
      verificationStale: false,
      assignedToId: "",
      previouslyAssignedToId: "",
      campaignId: fixedCampaignId ?? "",
      importId: "",
      noActivityDays: "",
      organizationId: "",
      organizationName: "",
    });
    setViewId("all");
  }, [filters.q, fixedCampaignId, onFiltersChange]);

  function applyView(id: string) {
    setViewId(id);
    const preset = PRESET_VIEWS.find((p) => p.id === id);
    if (preset) {
      const patch = preset.apply(currentUserId);
      onFiltersChange({
        q: "",
        status: "",
        emailStatus: "",
        verificationStale: false,
        assignedToId: "",
        previouslyAssignedToId: "",
        campaignId: fixedCampaignId ?? "",
        importId: "",
        noActivityDays: "",
        organizationId: "",
        organizationName: "",
        ...patch,
      });
      return;
    }
    const custom = savedViews.find((v) => v.id === id);
    if (custom) {
      onFiltersChange({ ...custom.filters, campaignId: fixedCampaignId ?? custom.filters.campaignId });
    }
  }

  function saveCurrentView() {
    const name = window.prompt("View name");
    if (!name?.trim()) return;
    const view: SavedView = {
      id: crypto.randomUUID(),
      name: name.trim(),
      filters: { ...filters },
    };
    const next = [...savedViews, view];
    setSavedViews(next);
    persistSavedViews(next);
    setViewId(view.id);
  }

  const statusOptions: ProspectStatus[] = [
    "NEW",
    "IN_PROGRESS",
    "CONTACTED",
    "REPLIED",
    "NOT_INTERESTED",
    "DO_NOT_CONTACT",
  ];

  const emailStatuses: ProspectEmailStatus[] = [
    "UNVERIFIED",
    "LIKELY",
    "VALID",
    "CONFIRMED",
    "ACCEPT_ALL",
    "WEBMAIL",
    "DISPOSABLE",
    "ROLE",
    "UNKNOWN",
    "INVALID",
    "BOUNCED",
  ];

  const currentViewName =
    PRESET_VIEWS.find((p) => p.id === viewId)?.name ??
    savedViews.find((v) => v.id === viewId)?.name ??
    "All prospects";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1 font-normal">
              {currentViewName}
              <ChevronDown className="size-3.5 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            {PRESET_VIEWS.map((p) => (
              <DropdownMenuItem key={p.id} onClick={() => applyView(p.id)}>
                {p.name}
              </DropdownMenuItem>
            ))}
            {savedViews.length ? <DropdownMenuSeparator /> : null}
            {savedViews.map((v) => (
              <DropdownMenuItem key={v.id} onClick={() => applyView(v.id)}>
                {v.name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={saveCurrentView}>Save current view…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 font-normal capitalize">
              Density: {density}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {(["compact", "default", "comfortable"] as const).map((d) => (
              <DropdownMenuItem key={d} onClick={() => onDensityChange(d)}>
                {d === "default" ? "Default (36px)" : d === "compact" ? "Compact (32px)" : "Comfortable (40px)"}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <DataToolbar
        searchValue={filters.q}
        onSearchChange={(q) => onFiltersChange({ ...filters, q })}
        searchPlaceholder="Search prospects… (/ to focus)"
        filters={
        <div className="flex flex-wrap items-center gap-2">
          <FilterPopover
            label="Status"
            active={!!filters.status}
            options={statusOptions.map((s) => ({ id: s, label: s.replace(/_/g, " ") }))}
            value={filters.status}
            onChange={(status) => onFiltersChange({ ...filters, status })}
          />
          <FilterPopover
            label="Email status"
            active={!!filters.emailStatus}
            options={emailStatuses.map((s) => ({ id: s, label: s.replace(/_/g, " ") }))}
            value={filters.emailStatus}
            onChange={(emailStatus) =>
              onFiltersChange({ ...filters, emailStatus: emailStatus as ProspectEmailStatus | "" })
            }
          />
          <Button
            type="button"
            variant={filters.verificationStale ? "default" : "outline"}
            size="sm"
            className="h-8"
            onClick={() =>
              onFiltersChange({
                ...filters,
                verificationStale: !filters.verificationStale,
              })
            }
          >
            Verification stale
          </Button>
          <FilterPopover
            label="Assigned to"
            active={!!filters.assignedToId}
            options={(lookups?.users ?? []).map((u) => ({ id: u.id, label: u.name }))}
            value={filters.assignedToId}
            onChange={(assignedToId) => onFiltersChange({ ...filters, assignedToId })}
          />
          <FilterPopover
            label="Previously assigned"
            active={!!filters.previouslyAssignedToId}
            options={(lookups?.users ?? []).map((u) => ({ id: u.id, label: u.name }))}
            value={filters.previouslyAssignedToId}
            onChange={(previouslyAssignedToId) =>
              onFiltersChange({ ...filters, previouslyAssignedToId })
            }
          />
          {!fixedCampaignId ? (
            <FilterPopover
              label="Campaign"
              active={!!filters.campaignId}
              options={(lookups?.campaigns ?? []).map((c) => ({ id: c.id, label: c.name }))}
              value={filters.campaignId}
              onChange={(campaignId) => onFiltersChange({ ...filters, campaignId })}
            />
          ) : null}
          <OrganizationFilterPopover
            active={!!filters.organizationId}
            organizationId={filters.organizationId}
            organizationName={filters.organizationName}
            onPick={(organizationId, organizationName) =>
              onFiltersChange({ ...filters, organizationId, organizationName })
            }
          />
          <FilterPopover
            label="Import"
            active={!!filters.importId}
            options={(lookups?.imports ?? []).map((i) => ({ id: i.id, label: i.name }))}
            value={filters.importId}
            onChange={(importId) => onFiltersChange({ ...filters, importId })}
          />
          <FilterPopover
            label="Last activity"
            active={!!filters.noActivityDays}
            options={[
              { id: "7", label: "No activity in 7 days" },
              { id: "30", label: "No activity in 30 days" },
              { id: "90", label: "No activity in 90 days" },
            ]}
            value={filters.noActivityDays}
            onChange={(noActivityDays) => onFiltersChange({ ...filters, noActivityDays })}
          />
        </div>
        }
      />

      {activeChips.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {activeChips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-1 text-caption"
            >
              <span className="text-muted-foreground">{chip.label}:</span>
              <span className="font-medium">{chip.value}</span>
              <button
                type="button"
                className="rounded p-0.5 hover:bg-muted"
                aria-label={`Remove ${chip.label} filter`}
                onClick={() => {
                  if (chip.key === "organizationId") {
                    onFiltersChange({
                      ...filters,
                      organizationId: "",
                      organizationName: "",
                    });
                  } else {
                    onFiltersChange({ ...filters, [chip.key]: "" });
                  }
                }}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          <Button type="button" variant="link" className="h-auto p-0 text-caption" onClick={clearAll}>
            Clear all
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function FilterPopover({
  label,
  active,
  options,
  value,
  onChange,
}: {
  label: string;
  active: boolean;
  options: { id: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const filtered = options.filter((o) =>
    o.label.toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterChip label={label} active={active} />
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" align="start">
        {options.length > 6 ? (
          <Input
            placeholder="Search…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="mb-2 h-8"
          />
        ) : null}
        <ul className="max-h-48 overflow-y-auto text-table">
          <li>
            <button
              type="button"
              className={cn(
                "w-full rounded-md px-2 py-1.5 text-left hover:bg-muted",
                !value && "bg-primary/10 text-primary",
              )}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              All
            </button>
          </li>
          {filtered.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className={cn(
                  "w-full rounded-md px-2 py-1.5 text-left hover:bg-muted",
                  value === o.id && "bg-primary/10 text-primary",
                )}
                onClick={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function OrganizationFilterPopover({
  active,
  organizationId,
  organizationName,
  onPick,
}: {
  active: boolean;
  organizationId: string;
  organizationName: string;
  value?: string;
  onPick: (id: string, name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      void fetch(`/api/organizations?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((d: { organizations: { id: string; name: string }[] }) =>
          setOptions(d.organizations ?? []),
        );
    }, 200);
    return () => clearTimeout(t);
  }, [q, open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterChip
          label={active ? organizationName || "Organization" : "Organization"}
          active={active}
        />
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <Input
          placeholder="Search organizations…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="mb-2 h-8"
        />
        <ul className="max-h-48 overflow-y-auto text-table">
          {organizationId ? (
            <li>
              <button
                type="button"
                className="w-full rounded-md px-2 py-1.5 text-left text-muted-foreground hover:bg-muted"
                onClick={() => {
                  onPick("", "");
                  setOpen(false);
                }}
              >
                Clear organization
              </button>
            </li>
          ) : null}
          {options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className={cn(
                  "w-full rounded-md px-2 py-1.5 text-left hover:bg-muted",
                  organizationId === o.id && "bg-primary/10 text-primary",
                )}
                onClick={() => {
                  onPick(o.id, o.name);
                  setOpen(false);
                }}
              >
                {o.name}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}