"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export default function DuplicateReviewClient() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id");
  const [candidate, setCandidate] = useState<{
    id: string;
    score: number;
    prospectA: { id: string; fullName: string; version: number };
    prospectB: { id: string; fullName: string; version: number };
  } | null>(null);

  useEffect(() => {
    if (!id) return;
    void fetch(`/api/duplicates/${id}`)
      .then((r) => r.json())
      .then((d) => setCandidate(d.candidate));
  }, [id]);

  async function merge() {
    if (!candidate) return;
    const survivorId = candidate.prospectA.id;
    const mergedIds = [candidate.prospectB.id];
    const res = await fetch("/api/prospects/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        survivorId,
        mergedIds,
        fieldChoices: {},
        versions: { [survivorId]: candidate.prospectA.version },
      }),
    });
    if (res.status === 409) {
      alert("Survivor changed — refresh and try again.");
      return;
    }
    if (!res.ok) {
      alert("Merge failed");
      return;
    }
    router.push("/duplicates");
  }

  if (!candidate) {
    return <p className="p-4 text-sm text-zinc-500">Loading…</p>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-lg font-semibold">Review duplicate pair</h1>
      <p className="text-sm text-zinc-600">Score: {candidate.score}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded border p-3">
          <p className="text-xs text-zinc-500">Survivor (A)</p>
          <p className="font-medium">{candidate.prospectA.fullName}</p>
        </div>
        <div className="rounded border p-3">
          <p className="text-xs text-zinc-500">Merge in (B)</p>
          <p className="font-medium">{candidate.prospectB.fullName}</p>
        </div>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void merge()}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white"
        >
          Merge
        </button>
        <button
          type="button"
          onClick={() =>
            void fetch(`/api/duplicates/${candidate.id}/not-duplicate`, {
              method: "POST",
            }).then(() => router.push("/duplicates"))
          }
          className="rounded-md border px-4 py-2 text-sm"
        >
          Not a duplicate
        </button>
      </div>
    </div>
  );
}
