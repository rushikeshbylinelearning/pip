"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type RunningImport = {
  id: string;
  name: string;
  status: string;
  progressPercent: number;
};

export function ImportRunningBanner() {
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

    poll();
    const id = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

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