"use client";

import {
  collectFilesFromDataTransfer,
  summarizeSkipped,
} from "@/lib/collect-dropped-files";
import { stashPendingFiles } from "@/lib/import-pending-file-store";
import { toast } from "@/lib/toast";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const DROP_PATHS = ["/prospects", "/imports", "/organizations"];

function importTypeForPath(pathname: string): "PROSPECTS" | "ORGANIZATIONS" {
  if (pathname === "/organizations" || pathname.startsWith("/organizations/")) {
    return "ORGANIZATIONS";
  }
  return "PROSPECTS";
}

export function ImportPageDropOverlay({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);

  const onPath = DROP_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  const importType = importTypeForPath(pathname);

  useEffect(() => {
    if (!enabled || !onPath) return;
    let depth = 0;
    const onEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      depth++;
      setActive(true);
    };
    const onLeave = (e: DragEvent) => {
      e.preventDefault();
      depth--;
      if (depth <= 0) {
        depth = 0;
        setActive(false);
      }
    };
    const onOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setActive(false);
      if (busy) return;
      setBusy(true);
      try {
        const collected = await collectFilesFromDataTransfer(e.dataTransfer!);
        const note = summarizeSkipped(collected.skipped);
        if (note) toast.info(note);
        if (!collected.files.length) return;
        const res = await fetch("/api/imports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: importType }),
        });
        if (!res.ok) {
          toast.error("Could not create import");
          return;
        }
        const data = (await res.json()) as { import: { id: string } };
        stashPendingFiles(data.import.id, collected.files);
        router.push(`/imports/${data.import.id}`);
      } finally {
        setBusy(false);
      }
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [enabled, onPath, busy, router, importType]);

  if (!enabled || !onPath || !active) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
      <div className="rounded-xl border-2 border-dashed border-primary bg-card px-12 py-10 text-center shadow-lg">
        <p className="text-lg font-semibold">
          Drop files to start a new {importType === "ORGANIZATIONS" ? "organizations" : "prospect"}{" "}
          import
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Folders, spreadsheets, and .zip archives supported
        </p>
      </div>
    </div>
  );
}