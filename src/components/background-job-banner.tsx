"use client";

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
  "verify-emails": "Checking domains",
  "enrich-prospects": "Enriching emails",
  "evaluate-engine": "Accuracy evaluation",
};

export function BackgroundJobBanner() {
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

  const job = jobs[0]!;
  const label = LABELS[job.type] ?? job.type;
  const pct =
    job.total > 0 ? Math.round((job.processed / job.total) * 100) : null;

  return (
    <Link
      href="/email-intelligence?tab=bulk"
      className="rounded-md bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-900 ring-1 ring-sky-200 hover:bg-sky-100"
    >
      {label} · {job.status.toLowerCase()}
      {pct != null ? ` · ${pct}%` : ""}
      {job.errors ? ` · ${job.errors} err` : ""}
    </Link>
  );
}