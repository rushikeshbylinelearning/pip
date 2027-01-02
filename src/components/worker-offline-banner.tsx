"use client";

import { useAppStatus } from "@/components/app-status-provider";
import { AlertTriangle } from "lucide-react";

export function WorkerOfflineBanner() {
  const { workerOffline: offline } = useAppStatus();

  if (!offline) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-6 py-1.5 text-caption font-medium text-amber-950 dark:text-amber-200"
    >
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      Background processing is offline — imports are paused
    </div>
  );
}
