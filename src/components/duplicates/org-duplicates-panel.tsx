"use client";

import { useCallback, useEffect, useState } from "react";

type OrgCandidate = {
  id: string;
  score: number;
  reasons: { rule: string; points: number; detail?: string }[];
  orgA: { id: string; name: string; domain: string | null; _count: { prospects: number } };
  orgB: { id: string; name: string; domain: string | null; _count: { prospects: number } };
};

export function OrgDuplicatesPanel() {
  const [items, setItems] = useState<OrgCandidate[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/org-duplicates?pageSize=50");
    const data = (await res.json()) as { items: OrgCandidate[] };
    setItems(data.items ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function notDuplicate(id: string) {
    await fetch(`/api/org-duplicates/${id}/not-duplicate`, { method: "POST" });
    await load();
  }

  async function merge(survivorId: string, mergedId: string) {
    await fetch("/api/organizations/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ survivorId, mergedId, fieldChoices: {} }),
    });
    await load();
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          className="rounded-md border px-3 py-1.5 text-sm"
          onClick={() => void fetch("/api/org-duplicates/scan", { method: "POST" })}
        >
          Run org scan
        </button>
      </div>
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {!loading && !items.length ? (
        <p className="text-sm text-muted-foreground">No organization duplicate candidates.</p>
      ) : null}
      <ul className="space-y-3">
        {items.map((c) => (
          <li key={c.id} className="rounded-lg border p-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <div>
                <strong>{c.orgA.name}</strong> ({c.orgA._count.prospects} prospects)
                <span className="mx-2 text-muted-foreground">vs</span>
                <strong>{c.orgB.name}</strong> ({c.orgB._count.prospects})
              </div>
              <span className="font-mono text-caption">score {c.score}</span>
            </div>
            <p className="mt-1 text-caption text-muted-foreground">
              {c.reasons.map((r) => r.rule).join(", ")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded border px-2 py-1"
                onClick={() => void merge(c.orgA.id, c.orgB.id)}
              >
                Merge → {c.orgA.name}
              </button>
              <button
                type="button"
                className="rounded border px-2 py-1"
                onClick={() => void notDuplicate(c.id)}
              >
                Not duplicate
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}