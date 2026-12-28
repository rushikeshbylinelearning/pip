"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/lib/toast";
import { Loader2 } from "lucide-react";
import { useState } from "react";

export function BounceImportCard() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<{
    matched: number;
    unmatched: number;
    bounces: number;
    confirmed: number;
    unsubscribes: number;
  } | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    const form = new FormData();
    form.set("file", file);
    const res = await fetch("/api/imports/bounce", { method: "POST", body: form });
    setBusy(false);
    if (!res.ok) {
      toast.error("Could not import bounce report");
      return;
    }
    const data = (await res.json()) as { summary: NonNullable<typeof summary> };
    setSummary(data.summary);
    toast.success("Bounce / delivery report applied");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-section-title">Bounce / delivery report</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-table">
        <p className="text-muted-foreground">
          Upload a CSV from any sending tool. Columns are auto-detected (email, event/status, date,
          reason). Hard bounces mark addresses bounced; delivered/opened/replied confirm them;
          unsubscribes set do-not-contact.
        </p>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <Button type="button" disabled={!file || busy} onClick={() => void upload()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Import report
        </Button>
        {summary ? (
          <ul className="text-caption text-muted-foreground">
            <li>Matched: {summary.matched}</li>
            <li>Unmatched: {summary.unmatched}</li>
            <li>Bounces: {summary.bounces}</li>
            <li>Confirmed: {summary.confirmed}</li>
            <li>Unsubscribes: {summary.unsubscribes}</li>
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}
