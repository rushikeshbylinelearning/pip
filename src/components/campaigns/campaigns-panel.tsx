"use client";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatNumber } from "@/lib/format";
import { formatRelativeTime, formatFullDate } from "@/lib/relative-time";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { Megaphone, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type CampaignRow = {
  id: string;
  name: string;
  description: string | null;
  active: boolean;
  prospectCount: number;
  lastActivityAt: string | null;
};

export function CampaignsPanel() {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(false);
    const res = await fetch("/api/campaigns");
    if (!res.ok) {
      setError(true);
      setLoading(false);
      return;
    }
    const data = (await res.json()) as { campaigns: CampaignRow[] };
    setCampaigns(data.campaigns);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function create() {
    setSaving(true);
    const res = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description }),
    });
    setSaving(false);
    if (!res.ok) {
      toast.error("Could not create campaign");
      return;
    }
    toast.success("Campaign created");
    setDialogOpen(false);
    setName("");
    setDescription("");
    await refresh();
  }

  async function toggleActive(c: CampaignRow) {
    setTogglingId(c.id);
    const res = await fetch(`/api/campaigns/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !c.active }),
    });
    setTogglingId(null);
    if (!res.ok) {
      toast.error("Update failed");
      return;
    }
    await refresh();
  }

  if (error) {
    return <ErrorState title="Could not load campaigns" onRetry={() => void refresh()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaigns"
        description="Group prospects for outreach and reporting."
        actions={
          <Button type="button" onClick={() => setDialogOpen(true)}>
            New campaign
          </Button>
        }
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New campaign</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <FormField label="Name">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Q1 outbound" />
            </FormField>
            <FormField label="Description">
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional"
              />
            </FormField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={!name.trim() || saving} onClick={() => void create()}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {loading ? (
        <CampaignSkeleton />
      ) : !campaigns.length ? (
        <EmptyState
          icon={Megaphone}
          title="No campaigns yet"
          description="Create a campaign to track prospect cohorts."
          action={{ label: "New campaign", onClick: () => setDialogOpen(true) }}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {campaigns.map((c) => (
            <Card key={c.id} className="flex flex-col">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-section-title leading-snug">
                    <Link href={`/campaigns/${c.id}`} className="hover:text-primary hover:underline">
                      {c.name}
                    </Link>
                  </CardTitle>
                  <ActiveSwitch
                    active={c.active}
                    disabled={togglingId === c.id}
                    onToggle={() => void toggleActive(c)}
                  />
                </div>
                {c.description ? (
                  <CardDescription className="line-clamp-2">{c.description}</CardDescription>
                ) : null}
              </CardHeader>
              <CardContent className="flex-1 space-y-1 text-table">
                <p>
                  <span className="font-tabular font-semibold">{formatNumber(c.prospectCount)}</span>{" "}
                  prospects
                </p>
                {c.lastActivityAt ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <p className="text-caption text-muted-foreground">
                        Last activity {formatRelativeTime(c.lastActivityAt)}
                      </p>
                    </TooltipTrigger>
                    <TooltipContent>{formatFullDate(c.lastActivityAt)}</TooltipContent>
                  </Tooltip>
                ) : (
                  <p className="text-caption text-muted-foreground">No activity yet</p>
                )}
              </CardContent>
              <CardFooter className="pt-0">
                <Button variant="outline" size="sm" asChild className="w-full">
                  <Link href={`/campaigns/${c.id}`}>Open</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function ActiveSwitch({
  active,
  disabled,
  onToggle,
}: {
  active: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent transition-colors",
        active ? "bg-primary" : "bg-muted",
        disabled && "opacity-50",
      )}
    >
      <span
        className={cn(
          "block size-4 translate-x-0.5 rounded-full bg-background shadow transition-transform",
          active && "translate-x-4",
        )}
      />
    </button>
  );
}

function CampaignSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {[1, 2, 3].map((i) => (
        <div key={i} className="h-40 animate-pulse rounded-lg border border-border bg-muted/40" />
      ))}
    </div>
  );
}