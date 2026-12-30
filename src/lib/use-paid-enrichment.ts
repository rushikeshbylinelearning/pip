"use client";

import { useEffect, useState } from "react";

export function usePaidEnrichment(): boolean | null {
  const [paid, setPaid] = useState<boolean | null>(null);
  useEffect(() => {
    void fetch("/api/feature-flags", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { paidEnrichment: false }))
      .then((d: { paidEnrichment?: boolean }) => setPaid(Boolean(d.paidEnrichment)))
      .catch(() => setPaid(false));
  }, []);
  return paid;
}