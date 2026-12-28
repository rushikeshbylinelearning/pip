"use client";

import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";

export function WorkerOfflineBanner() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    async function poll() {
      try {
        const res = await fetch("/api/health");
        const data = (await res.json()) as { worker?: boolean };
        if (active) setOffline(!data.worker);
      } catch {
        if (active) setOffline(true);
      }
    }
    void poll();
    const id = setInterval(poll, 15_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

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