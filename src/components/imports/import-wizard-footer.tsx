"use client";

import { Button } from "@/components/ui/button";
import type { ReactNode } from "react";

export function ImportWizardFooter({
  backLabel = "Back",
  onBack,
  backDisabled,
  primaryLabel,
  onPrimary,
  primaryDisabled,
  primaryBusy,
  hint,
  extra,
}: {
  backLabel?: string;
  onBack?: () => void;
  backDisabled?: boolean;
  primaryLabel?: string;
  onPrimary?: () => void;
  primaryDisabled?: boolean;
  primaryBusy?: boolean;
  hint?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div className="sticky bottom-0 z-20 -mx-6 mt-6 border-t border-border bg-background/95 px-6 py-3 backdrop-blur">
      {hint ? <div className="mb-2 text-sm">{hint}</div> : null}
      {extra ? <div className="mb-3">{extra}</div> : null}
      <div className="flex items-center justify-between gap-3">
        {onBack ? (
          <Button
            type="button"
            variant="outline"
            onClick={onBack}
            disabled={backDisabled}
          >
            {backLabel}
          </Button>
        ) : (
          <span />
        )}
        {primaryLabel && onPrimary ? (
          <Button
            type="button"
            onClick={onPrimary}
            disabled={primaryDisabled || primaryBusy}
          >
            {primaryBusy ? "Please wait…" : primaryLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
