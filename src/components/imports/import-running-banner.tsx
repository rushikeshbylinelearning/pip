"use client";

import { useAppStatus } from "@/components/app-status-provider";
import Link from "next/link";

export function ImportRunningBanner() {
  const { runningImport: running } = useAppStatus();

  if (!running) return null;

  return (
    <Link
      href={`/imports/${running.id}`}
      className="rounded-md bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"
    >
      Import running · {running.progressPercent}%
    </Link>
  );
}