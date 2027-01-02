"use client";

import type { ImportStepProps } from "@/components/imports/import-wizard";
import type { ImportDto } from "@/components/imports/import-dto";
import { ImportWizardFooter } from "@/components/imports/import-wizard-footer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { toast } from "@/lib/toast";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function ImportDoneStep({
  imp,
  onUpdate,
  onRefresh,
  onGoToStep,
}: ImportStepProps) {
  const router = useRouter();
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [undoName, setUndoName] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const failed = imp.status === "FAILED" || imp.status === "CANCELLED";
  const created = imp.newCount ?? 0;
  const updated = (imp.mergeCount ?? 0) + (imp.conflictCount ?? 0);
  const skipped = imp.skippedCount ?? 0;
  const prospectsHref =
    (imp.type ?? "PROSPECTS") === "ORGANIZATIONS"
      ? "/organizations"
      : `/prospects?importId=${imp.id}`;

  async function undo() {
    const res = await fetch(`/api/imports/${imp.id}/undo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmName: undoName }),
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? "Could not undo this import");
      return;
    }
    const data = (await res.json()) as { import: ImportDto };
    if (data.import) onUpdate(data.import);
    await onRefresh();
    setConfirmUndo(false);
  }

  async function tryAgain() {
    onGoToStep(2);
  }

  if (failed) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-base font-semibold">The import did not finish</h2>
          <p className="mt-2 text-sm">
            {imp.status === "CANCELLED"
              ? "The import was cancelled. Rows already saved are still in the workspace."
              : "Something went wrong while saving these rows. You can try again from the check step."}
          </p>
        </div>
        <button
          type="button"
          className="text-sm text-primary underline"
          onClick={() => setShowDetails((v) => !v)}
        >
          {showDetails ? "Hide details" : "Details"}
        </button>
        {showDetails ? (
          <pre className="overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs">
            {imp.errorMessage ?? imp.status}
          </pre>
        ) : null}
        <ImportWizardFooter
          onBack={() => onGoToStep(2)}
          primaryLabel="Try again"
          onPrimary={() => void tryAgain()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Import complete</h2>
        <ul className="mt-2 space-y-1 text-sm">
          <li>{created.toLocaleString()} added</li>
          <li>{updated.toLocaleString()} updated</li>
          <li>{skipped.toLocaleString()} skipped</li>
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button asChild>
          <Link href={prospectsHref}>
            {(imp.type ?? "PROSPECTS") === "ORGANIZATIONS"
              ? "View imported organizations"
              : "View imported prospects"}
          </Link>
        </Button>
        <a
          className="text-sm text-primary underline-offset-4 hover:underline"
          href={`/api/imports/${imp.id}/export?kind=skipped`}
        >
          Download skipped rows
        </a>
        <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline">
              More
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem
              onSelect={() => {
                setConfirmUndo(true);
              }}
            >
              Undo import
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {confirmUndo ? (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="text-sm">
            Undo removes the prospects added by this import. Type the import name
            to confirm.
          </p>
          <Input
            value={undoName}
            onChange={(e) => setUndoName(e.target.value)}
            aria-label="Import name"
            placeholder={imp.name}
          />
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              disabled={undoName !== imp.name}
              onClick={() => void undo()}
            >
              Undo import
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmUndo(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {imp.status === "ROLLED_BACK" ? (
        <p className="text-sm text-muted-foreground">This import was undone.</p>
      ) : null}

      <ImportWizardFooter
        onBack={() => router.push("/imports")}
        backLabel="Back to imports"
      />
    </div>
  );
}
