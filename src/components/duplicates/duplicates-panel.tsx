"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { OrgDuplicatesPanel } from "@/components/duplicates/org-duplicates-panel";

type EntityTab = "prospects" | "organizations";
type Tab = "strong" | "possible" | "reviewed";

type CandidateRow = {
  id: string;
  score: number;
  reasons: { rule: string; points: number }[];
  status: string;
  detectedBy: string | null;
  createdAt: string;
  prospectA: {
    id: string;
    fullName: string;
    organization?: { name: string } | null;
    emails: { email: string }[];
  };
  prospectB: {
    id: string;
    fullName: string;
    organization?: { name: string } | null;
    emails: { email: string }[];
  };
};

export function DuplicatesPanel() {
  const [entityTab, setEntityTab] = useState<EntityTab>("prospects");
  const [tab, setTab] = useState<Tab>("strong");
  const [items, setItems] = useState<CandidateRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ pageSize: "50", page: "1" });
    if (tab === "reviewed") {
      params.set("status", "NOT_DUPLICATE");
    } else {
      params.set("status", "OPEN");
      params.set("band", tab);
    }
    const res = await fetch(`/api/duplicates?${params}`);
    const data = (await res.json()) as { items: CandidateRow[] };
    setItems(data.items ?? []);
    setLoading(false);
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  async function notDuplicate(id: string) {
    await fetch(`/api/duplicates/${id}/not-duplicate`, { method: "POST" });
    await load();
  }

  async function runScan() {
    await fetch("/api/duplicates/scan", { method: "POST", body: "{}" });
    alert("Dedup scan enqueued");
  }

  if (entityTab === "organizations") {
    return (
      <div className="space-y-4">
        <EntityTabs entityTab={entityTab} setEntityTab={setEntityTab} />
        <OrgDuplicatesPanel />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <EntityTabs entityTab={entityTab} setEntityTab={setEntityTab} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Prospect duplicates</h1>
        <button
          type="button"
          onClick={() => void runScan()}
          className="rounded-md border px-3 py-1.5 text-sm hover:bg-zinc-50"
        >
          Run scan
        </button>
      </div>

      <div className="flex gap-2 text-sm">
        {(["strong", "possible", "reviewed"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-md px-3 py-1 capitalize ${
              tab === t ? "bg-zinc-900 text-white" : "border border-zinc-200"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-500">
              <tr>
                <th className="p-2">Score</th>
                <th className="p-2">Prospect A</th>
                <th className="p-2">Prospect B</th>
                <th className="p-2">Detected</th>
                <th className="p-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id} className="border-t border-zinc-100">
                  <td className="p-2 font-medium" title={JSON.stringify(row.reasons)}>
                    {row.score}
                  </td>
                  <td className="p-2">
                    <ProspectCell p={row.prospectA} />
                  </td>
                  <td className="p-2">
                    <ProspectCell p={row.prospectB} />
                  </td>
                  <td className="p-2 text-xs text-zinc-500">
                    {row.detectedBy ?? "—"}
                    <br />
                    {new Date(row.createdAt).toLocaleDateString()}
                  </td>
                  <td className="p-2 space-x-2">
                    <Link
                      href={`/duplicates/review?id=${row.id}`}
                      className="text-xs font-medium text-blue-600 hover:underline"
                    >
                      Review
                    </Link>
                    {row.status === "OPEN" ? (
                      <button
                        type="button"
                        className="text-xs text-zinc-600 hover:underline"
                        onClick={() => void notDuplicate(row.id)}
                      >
                        Not duplicate
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!items.length ? (
            <p className="p-4 text-sm text-zinc-500">No pairs in this tab.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function EntityTabs({
  entityTab,
  setEntityTab,
}: {
  entityTab: EntityTab;
  setEntityTab: (t: EntityTab) => void;
}) {
  return (
    <div className="flex gap-2 border-b pb-2 text-sm">
      {(
        [
          ["prospects", "Prospects"],
          ["organizations", "Organizations"],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          type="button"
          className={`rounded-md px-3 py-1 ${entityTab === id ? "bg-muted font-medium" : ""}`}
          onClick={() => setEntityTab(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function ProspectCell({
  p,
}: {
  p: CandidateRow["prospectA"];
}) {
  return (
    <div>
      <Link href={`/prospects?p=${p.id}`} className="font-medium hover:underline">
        {p.fullName}
      </Link>
      <p className="text-xs text-zinc-500">{p.organization?.name ?? "—"}</p>
      <p className="text-xs text-zinc-400">{p.emails[0]?.email ?? ""}</p>
    </div>
  );
}