"use client";

import { useAppStatus } from "@/components/app-status-provider";
import { formatImportStageLabel } from "@/lib/import-progress";
import { Button } from "@/components/ui/button";
import Link from "next/link";

export function ImportJobIndicator() {
  const { runningImport: running } = useAppStatus();

  if (!running) return null;

  return (
    <Button variant="outline" size="sm" className="h-8 font-normal" asChild>
      <Link href={`/imports/${running.id}`} aria-label="Import in progress">
        <span className="text-table">Import</span>
        <span className="max-w-[200px] truncate text-caption text-muted-foreground">
          {running.liveProgress
            ? `${running.liveProgress.saved.toLocaleString()}/${running.liveProgress.total.toLocaleString()} · ${running.progressPercent}%`
            : `${formatImportStageLabel(running.status, running.currentStage)} ${running.progressPercent}%`}
        </span>
      </Link>
    </Button>
  );
}
