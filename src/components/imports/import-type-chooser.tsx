"use client";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Building2, Users, MailWarning, Download } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";

export function ImportTypeChooser() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const autoStarted = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);

  const start = useCallback(
    async (type: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES") => {
      setBusy(type);
      try {
        const res = await fetch("/api/imports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type }),
        });
        if (!res.ok) {
          toast.error("Could not create import");
          return;
        }
        const data = (await res.json()) as { import: { id: string } };
        router.push(`/imports/${data.import.id}`);
      } finally {
        setBusy(null);
      }
    },
    [router],
  );

  useEffect(() => {
    const type = searchParams.get("type");
    if (autoStarted.current || type !== "ORGANIZATIONS") return;
    autoStarted.current = true;
    void start("ORGANIZATIONS");
  }, [searchParams, start]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="New import"
        description="Choose what you are importing. The same upload, mapping, and review flow applies to each type."
        breadcrumbs={[
          { label: "Imports", href: "/imports" },
          { label: "New" },
        ]}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-section-title">
              <Users className="size-5" />
              Prospects
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3 text-table text-muted-foreground">
            <p>People, emails, and organizations from conference lists and CRM exports.</p>
            <Button
              type="button"
              className="mt-auto w-fit"
              disabled={busy != null}
              onClick={() => void start("PROSPECTS")}
            >
              {busy === "PROSPECTS" ? "Starting…" : "Start prospect import"}
            </Button>
          </CardContent>
        </Card>

        <Card className="flex flex-col border-primary/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-section-title">
              <Building2 className="size-5" />
              Organizations
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3 text-table text-muted-foreground">
            <p>
              Companies with domains and websites. Adds or updates organizations, domains, and
              aliases. Can link existing prospects by email domain.
            </p>
            <OrgTemplateDownload />
            <Button
              type="button"
              className="mt-auto w-fit"
              disabled={busy != null}
              onClick={() => void start("ORGANIZATIONS")}
            >
              {busy === "ORGANIZATIONS" ? "Starting…" : "Start organizations import"}
            </Button>
          </CardContent>
        </Card>

        <Card className="flex flex-col sm:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-section-title">
              <MailWarning className="size-5" />
              Bounce report
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-table text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>CSV bounce events to update email verification status (no prospect creation).</p>
            <Button type="button" variant="outline" asChild className="w-fit">
              <Link href="/imports">Use bounce upload on imports list</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function OrgTemplateDownload() {
  return (
    <a
      href="/api/imports/organizations/template"
      download="organizations-import-template.xlsx"
      className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
    >
      <Download className="size-4" />
      Download template (.xlsx)
    </a>
  );
}