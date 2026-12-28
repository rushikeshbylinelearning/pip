"use client";

import { formatImportStageLabel } from "@/lib/import-progress";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { useEffect, useState } from "react";

import type { ImportLiveProgress } from "@/modules/imports/live-progress";

type RunningImport = {
  id: string;
  name: string;
  status: string;
  progressPercent: number;
  currentStage?: string | null;
  liveProgress?: ImportLiveProgress | null;
};

export function ImportJobIndicator() {
  const [running, setRunning] = useState<RunningImport | null>(null);

  useEffect(() => {
    let active = true;
    async function poll() {
      try {
        const res = await fetch("/api/imports/running");
        if (!res.ok) return;
        const data = (await res.json()) as { import: RunningImport | null };
        if (active) setRunning(data.import);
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