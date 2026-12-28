"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useEffect, useState } from "react";

type ExportRow = {
  id: string;
  format: string;
  status: string;
  rowCount: number;
  filterSummary: Record<string, unknown>;
  createdAt: string;
  expiresAt: string;
  userName: string;
  downloadUrl: string | null;
};

export function ExportHistorySection() {
  const [exports, setExports] = useState<ExportRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/prospects/exports")
      .then(async (res) => {
        if (res.status === 403) {
          setError("You do not have export permission.");
          return;
        }
        if (!res.ok) throw new Error("load failed");
        const data = (await res.json()) as { exports: ExportRow[] };
        setExports(data.exports);
      })
      .catch(() => setError("Could not load export history."));
  }, []);

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">Export history</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-table text-muted-foreground">{error}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-2">
        <CardTitle className="text-section-title">Export history</CardTitle>
        <p className="text-caption text-muted-foreground">
          Files expire after 7 days.
        </p>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        {exports.length === 0 ? (
          <p className="px-4 py-6 text-table text-muted-foreground">No exports yet.</p>
        ) : (
          <table className="w-full text-left text-table">
            <thead className="border-t border-border bg-muted/50 text-caption uppercase">
              <tr>
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Format</th>
                <th className="px-3 py-2">Rows</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">User</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {exports.map((e) => (
                <tr key={e.id} className="border-t border-border">
                  <td className="px-3 py-2 text-caption">
                    {new Date(e.createdAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2">{e.format}</td>
                  <td className="px-3 py-2 font-tabular">{e.rowCount.toLocaleString()}</td>
                  <td className="px-3 py-2">{e.status}</td>
                  <td className="px-3 py-2">{e.userName}</td>
                  <td className="px-3 py-2 text-right">
                    {e.downloadUrl ? (
                      <Button variant="link" size="sm" asChild className="h-auto p-0">
                        <a href={e.downloadUrl}>Download</a>
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}