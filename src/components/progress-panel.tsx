"use client";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { Pause, Play, X } from "lucide-react";

export function ProgressPanel({
  label,
  percent,
  processed,
  total,
  rowsPerSec,
  eta,
  status,
  onPause,
  onResume,
  onCancel,
  className,
}: {
  label: string;
  percent?: number | null;
  processed?: number;
  total?: number;
  rowsPerSec?: number | null;
  eta?: string | null;
  status?: string;
  onPause?: () => void;
  onResume?: () => void;
  onCancel?: () => void;
  className?: string;
}) {
  const pct =
    percent != null
      ? Math.min(100, Math.max(0, percent))
      : total && total > 0 && processed != null
        ? Math.round((processed / total) * 100)
        : 0;

  const showControls = onPause || onResume || onCancel;

  return (
    <div className={cn("space-y-2 rounded-lg border border-border p-3", className)}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-table font-medium text-foreground">{label}</p>
          <p className="text-caption capitalize">
            {status?.toLowerCase() ?? "running"}
            {processed != null && total != null ? (
              <>
                {" "}
                ·{" "}
                <span className="font-tabular">
                  {processed.toLocaleString()} / {total.toLocaleString()}
                </span>
              </>
            ) : null}
          </p>
        </div>
        <span className="font-tabular text-table font-semibold text-foreground">{pct}%</span>
      </div>
      <Progress value={pct} className="h-1.5" />
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
        <span>
          {rowsPerSec != null ? (
            <span className="font-tabular">{rowsPerSec.toFixed(1)} rows/s</span>
          ) : null}
          {rowsPerSec != null && eta ? " · " : null}
          {eta ? <span>ETA {eta}</span> : null}
        </span>
        {showControls ? (
          <div className="flex items-center gap-1">
            {onResume ? (
              <Button type="button" variant="ghost" size="icon" className="size-7" onClick={onResume} aria-label="Resume">
                <Play className="size-3.5" />
              </Button>
            ) : null}
            {onPause ? (
              <Button type="button" variant="ghost" size="icon" className="size-7" onClick={onPause} aria-label="Pause">
                <Pause className="size-3.5" />
              </Button>
            ) : null}
            {onCancel ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 text-destructive"
                onClick={onCancel}
                aria-label="Cancel"
              >
                <X className="size-3.5" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}