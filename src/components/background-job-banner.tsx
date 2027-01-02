"use client";

import { useAppStatus } from "@/components/app-status-provider";
import Link from "next/link";

const LABELS: Record<string, string> = {
  "learn-patterns-all": "Pattern learning",
  "generate-candidates": "Generating emails",
  "verify-emails": "Checking domains",
  "enrich-prospects": "Enriching emails",
  "evaluate-engine": "Accuracy evaluation",
};

export function BackgroundJobBanner() {
  const { jobs } = useAppStatus();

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