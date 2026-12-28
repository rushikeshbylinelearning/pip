"use client";

import { ProgressPanel } from "@/components/progress-panel";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

type ActiveJob = {
  id: string;
  type: string;
  status: string;
  total: number;
  processed: number;
  errors: number;
};

const LABELS: Record<string, string> = {
  "learn-patterns-all": "Pattern learning",
  "generate-candidates": "Generating emails",
  "verify-emails": "Verifying emails",
  "recompute-patterns": "Recomputing patterns",
  "enrich-prospects": "Enriching emails",
  "evaluate-engine": "Accuracy evaluation",
};

function jobHref(type: string): string {
  if (type.includes("pattern") || type === "learn-patterns-all") {
    return "/organizations";
  }
  return "/email-intelligence?tab=bulk";
}

export function BackgroundJobIndicator({ className }: { className?: string }) {
  const [jobs, setJobs] = useState<ActiveJob[]>([]);

  useEffect(() => {
    let active = true;
    async function poll() {
      try {
        const res = await fetch("/api/background-jobs/active");
        if (!res.ok) return;
        const data = (await res.json()) as { jobs: ActiveJob[] };
        if (active) setJobs(data.jobs ?? []);
      } catch {
        // ignore
      }
    }
    void poll();
    const id = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  if (!jobs.length) return null;

  const primary = jobs[0]!;
  const pct =
    primary.total > 0 ? Math.round((primary.processed / primary.total) * 100) : null;
  const label = LABELS[primary.type] ?? primary.type;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("h-8 gap-2 font-normal", className)}
          aria-label="Background jobs in progress"
        >
          <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden />
          <span className="text-table">{label}</span>
          {pct != null ? (
            <span className="font-tabular text-caption text-muted-foreground">{pct}%</span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3">
        <p className="mb-2 text-section-title">Background jobs</p>
        <div className="space-y-2">
          {jobs.map((job) => {
            const jobLabel = LABELS[job.type] ?? job.type;
            const jobPct =
              job.total > 0 ? Math.round((job.processed / job.total) * 100) : 0;
            return (
              <div key={job.id} className="space-y-2">
                <ProgressPanel
                  label={jobLabel}
                  percent={jobPct}
                  processed={job.processed}
                  total={job.total}
                  status={job.status}
                />
                {job.errors ? (
                  <p className="text-caption text-destructive">{job.errors} errors</p>
                ) : null}
                <Button variant="link" className="h-auto p-0 text-table" asChild>
                  <Link href={jobHref(job.type)}>View details</Link>
                </Button>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}