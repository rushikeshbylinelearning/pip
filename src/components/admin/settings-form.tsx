"use client";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { savePaidEnrichment, saveVisibility } from "@/app/(app)/admin/settings/actions";
import type { ProspectVisibility } from "@/modules/settings/service";
import { toast } from "@/lib/toast";
import { useTheme } from "next-themes";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export function SettingsForm({
  initialVisibility,
  initialPaidEnrichment,
}: {
  initialVisibility: ProspectVisibility;
  initialPaidEnrichment: boolean;
}) {
  const [visibility, setVisibility] = useState(initialVisibility);
  const [paidEnrichment, setPaidEnrichment] = useState(initialPaidEnrichment);
  const [savingPaid, setSavingPaid] = useState(false);
  const [saving, setSaving] = useState(false);
  const { theme, setTheme } = useTheme();

  async function onSaveVisibility() {
    setSaving(true);
    try {
      await saveVisibility(visibility);
      toast.success("Visibility settings saved");
    } catch {
      toast.error("Could not save settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsShell>
      <PageHeader
        title="Settings"
        description="Workspace configuration and preferences."
        breadcrumbs={[
          { label: "Admin", href: "/admin/users" },
          { label: "Settings" },
        ]}
      />

      <div className="grid grid-cols-[200px_minmax(0,1fr)] gap-8">
        <nav className="sticky top-0 h-fit space-y-1 text-sm">
          {[
            ["#visibility", "Visibility"],
            ["#enrichment", "Enrichment"],
            ["#ai", "AI"],
            ["#appearance", "Appearance"],
            ["#retention", "Data retention"],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="block rounded-md px-3 py-2 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="space-y-6">
          <Card id="visibility">
            <CardHeader>
              <CardTitle className="text-section-title">Visibility</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3">
              <VisibilityCard
                title="Everyone sees all prospects"
                description="Sales users can browse and search the full prospect database."
                selected={visibility === "ALL"}
                onSelect={() => setVisibility("ALL")}
              />
              <VisibilityCard
                title="Sales see only assigned"
                description="Non-admin users only see prospects assigned to them."
                selected={visibility === "ASSIGNED_ONLY"}
                onSelect={() => setVisibility("ASSIGNED_ONLY")}
              />
              <Button type="button" onClick={() => void onSaveVisibility()} disabled={saving} className="col-span-2 w-fit">
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Save visibility
              </Button>
            </CardContent>
          </Card>

          <div id="enrichment" className="space-y-6">
            <PaidEnrichmentCard
              enabled={paidEnrichment}
              saving={savingPaid}
              onToggle={setPaidEnrichment}
              onSave={async () => {
                setSavingPaid(true);
                try {
                  await savePaidEnrichment(paidEnrichment);
                  toast.success("Enrichment settings saved");
                } catch {
                  toast.error("Could not save");
                } finally {
                  setSavingPaid(false);
                }
              }}
            />
            {paidEnrichment ? (
              <div className="grid grid-cols-2 gap-6">
                <VerificationSettingsCard />
                <EnrichmentSettingsCard />
              </div>
            ) : null}
          </div>
          <div id="ai">
            <AiSettingsCard />
          </div>

          <Card id="appearance">
            <CardHeader>
              <CardTitle className="text-section-title">Theme default</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {(["light", "dark", "system"] as const).map((t) => (
                <Button
                  key={t}
                  type="button"
                  variant={theme === t ? "default" : "outline"}
                  size="sm"
                  className="capitalize"
                  onClick={() => setTheme(t)}
                >
                  {t}
                </Button>
              ))}
              <p className="w-full text-caption text-muted-foreground">
                Sets your personal appearance preference (also available from the account menu).
              </p>
            </CardContent>
          </Card>

          <Card id="retention">
            <CardHeader>
              <CardTitle className="text-section-title">Data retention</CardTitle>
            </CardHeader>
            <CardContent className="text-table text-muted-foreground">
              Retention policies are managed at the database level in this release. Contact your
              operator for export and deletion workflows.
            </CardContent>
          </Card>
        </div>
      </div>
    </SettingsShell>
  );
}

function PaidEnrichmentCard({
  enabled,
  saving,
  onToggle,
  onSave,
}: {
  enabled: boolean;
  saving: boolean;
  onToggle: (v: boolean) => void;
  onSave: () => void | Promise<void>;
}) {
  return (
    <Card data-testid="paid-enrichment-settings">
      <CardHeader>
        <CardTitle className="text-section-title">Paid enrichment & verification</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-table">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="mt-1"
            checked={enabled}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <span>
            <span className="font-medium text-foreground">Enable paid finder & verification providers</span>
            <span className="mt-1 block text-muted-foreground">
              When off, Enrich uses pattern permutations only (no credits). Provider settings and
              credit budgets are hidden.
            </span>
          </span>
        </label>
        <Button type="button" size="sm" disabled={saving} onClick={() => void onSave()}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          Save
        </Button>
      </CardContent>
    </Card>
  );
}

function VerificationSettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<{
    useMockProvider: boolean;
    order: string[];
    monthlyCreditBudget: number;
    dailyCap: number;
    perUserDailyCap: number;
    reVerifyDays: number;
    verifyBeforeOutreach: boolean;
    providers: Array<{
      id: string;
      enabled: boolean;
      configured: boolean;
      hint: string;
    }>;
  } | null>(null);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [budget, setBudget] = useState<{ monthlyUsed: number; monthlyBudget: number } | null>(null);

  useEffect(() => {
    void fetch("/api/admin/verification-settings")
      .then((r) => r.json())
      .then((d) => {
        setSettings(d.settings);
        setBudget(d.budget);
      })
      .finally(() => setLoading(false));
  }, []);

  async function save() {
    if (!settings) return;
    setSaving(true);
    const providers: Record<string, { enabled: boolean; apiKey?: string }> = {};
    for (const p of settings.providers) {
      providers[p.id] = {
        enabled: p.enabled,
        ...(keys[p.id]?.trim() ? { apiKey: keys[p.id] } : {}),
      };
    }
    const res = await fetch("/api/admin/verification-settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        useMockProvider: settings.useMockProvider,
        order: settings.order,
        monthlyCreditBudget: settings.monthlyCreditBudget,
        dailyCap: settings.dailyCap,
        perUserDailyCap: settings.perUserDailyCap,
        reVerifyDays: settings.reVerifyDays,
        verifyBeforeOutreach: settings.verifyBeforeOutreach,
        providers,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      toast.error("Could not save verification settings");
      return;
    }
    const d = (await res.json()) as { settings: NonNullable<typeof settings> };
    setSettings(d.settings);
    setKeys({});
    toast.success("Verification settings saved");
  }

  async function testConnection(id: string) {
    const res = await fetch("/api/admin/verification-settings/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: id }),
    });
    const d = (await res.json()) as { health?: { ok: boolean; message?: string; credits?: number } };
    if (d.health?.ok) {
      toast.success(
        `${id} connected${d.health.credits != null ? ` · ${d.health.credits} credits` : ""}`,
      );
    } else {
      toast.error(d.health?.message ?? "Connection failed");
    }
  }

  if (loading || !settings) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">Verification</CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground text-table">Loading…</CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-section-title">Verification</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-table">
        {budget ? (
          <p className="text-muted-foreground">
            Credits used this month:{" "}
            <span className="font-tabular text-foreground">
              {budget.monthlyUsed} / {budget.monthlyBudget}
            </span>
          </p>
        ) : null}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.useMockProvider}
            onChange={(e) =>
              setSettings({ ...settings, useMockProvider: e.target.checked })
            }
          />
          Use mock provider (dev / tests)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.verifyBeforeOutreach}
            onChange={(e) =>
              setSettings({ ...settings, verifyBeforeOutreach: e.target.checked })
            }
          />
          Verify before outreach (default on)
        </label>
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              ["monthlyCreditBudget", "Monthly credit budget"],
              ["dailyCap", "Daily cap"],
              ["perUserDailyCap", "Per-user daily cap"],
              ["reVerifyDays", "Re-verify window (days)"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="grid gap-1">
              <span className="text-caption text-muted-foreground">{label}</span>
              <input
                type="number"
                className="rounded-md border border-border bg-background px-2 py-1.5"
                value={settings[key]}
                onChange={(e) =>
                  setSettings({ ...settings, [key]: Number(e.target.value) })
                }
              />
            </label>
          ))}
        </div>
        <div className="space-y-3">
          {settings.providers.map((p, idx) => (
            <div key={p.id} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 font-medium capitalize">
                  <input
                    type="checkbox"
                    checked={p.enabled}
                    onChange={(e) => {
                      const providers = settings.providers.map((x) =>
                        x.id === p.id ? { ...x, enabled: e.target.checked } : x,
                      );
                      setSettings({ ...settings, providers });
                    }}
                  />
                  {p.id}
                  {idx === 0 ? (
                    <span className="text-caption font-normal text-muted-foreground">primary</span>
                  ) : (
                    <span className="text-caption font-normal text-muted-foreground">fallback</span>
                  )}
                </label>
                <Button type="button" size="sm" variant="outline" onClick={() => void testConnection(p.id)}>
                  Test connection
                </Button>
              </div>
              <p className="mt-1 text-caption text-muted-foreground">
                {p.configured ? `Key ${p.hint}` : "No API key stored"}
              </p>
              <input
                type="password"
                autoComplete="off"
                placeholder="Paste API key (never shown again)"
                className="mt-2 w-full rounded-md border border-border bg-background px-2 py-1.5"
                value={keys[p.id] ?? ""}
                onChange={(e) => setKeys({ ...keys, [p.id]: e.target.value })}
              />
            </div>
          ))}
        </div>
        <Button type="button" onClick={() => void save()} disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          Save verification
        </Button>
      </CardContent>
    </Card>
  );
}

function EnrichmentSettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<{
    useMockProvider: boolean;
    order: string[];
    monthlyCreditBudget: number;
    dailyCap: number;
    perUserDailyCap: number;
    sendLinkedinUrl: boolean;
    verifyBeforeAccepting: boolean;
    providers: Array<{ id: string; enabled: boolean; configured: boolean; hint: string }>;
  } | null>(null);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [budget, setBudget] = useState<{ monthlyUsed: number; monthlyBudget: number } | null>(
    null,
  );

  useEffect(() => {
    void fetch("/api/admin/enrichment-settings")
      .then((r) => r.json())
      .then((d) => {
        setSettings(d.settings);
        setBudget(d.budget);
      })
      .finally(() => setLoading(false));
  }, []);

  async function save() {
    if (!settings) return;
    setSaving(true);
    const providers: Record<string, { enabled: boolean; apiKey?: string }> = {};
    for (const p of settings.providers) {
      providers[p.id] = {
        enabled: p.enabled,
        ...(keys[p.id]?.trim() ? { apiKey: keys[p.id] } : {}),
      };
    }
    const res = await fetch("/api/admin/enrichment-settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        useMockProvider: settings.useMockProvider,
        order: settings.order,
        monthlyCreditBudget: settings.monthlyCreditBudget,
        dailyCap: settings.dailyCap,
        perUserDailyCap: settings.perUserDailyCap,
        sendLinkedinUrl: settings.sendLinkedinUrl,
        verifyBeforeAccepting: settings.verifyBeforeAccepting,
        providers,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      toast.error("Could not save enrichment settings");
      return;
    }
    toast.success("Enrichment settings saved");
    setKeys({});
  }

  if (loading || !settings) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">Enrichment</CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground">Loading…</CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-section-title">Enrichment</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {budget ? (
          <p className="text-caption text-muted-foreground">
            Finder credits this month: {budget.monthlyUsed} / {budget.monthlyBudget}
          </p>
        ) : null}
        <label className="flex items-center gap-2 text-table">
          <input
            type="checkbox"
            checked={settings.useMockProvider}
            onChange={(e) => setSettings({ ...settings, useMockProvider: e.target.checked })}
          />
          Use mock finder (dev)
        </label>
        <label className="flex items-center gap-2 text-table">
          <input
            type="checkbox"
            checked={settings.sendLinkedinUrl}
            onChange={(e) => setSettings({ ...settings, sendLinkedinUrl: e.target.checked })}
          />
          Send LinkedIn URL to finders
        </label>
        <label className="flex items-center gap-2 text-table">
          <input
            type="checkbox"
            checked={settings.verifyBeforeAccepting}
            onChange={(e) =>
              setSettings({ ...settings, verifyBeforeAccepting: e.target.checked })
            }
          />
          Verify before accepting pattern matches
        </label>
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              ["monthlyCreditBudget", "Monthly credit budget"],
              ["dailyCap", "Daily cap"],
              ["perUserDailyCap", "Per-user daily cap"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="grid gap-1">
              <span className="text-caption text-muted-foreground">{label}</span>
              <input
                type="number"
                className="rounded-md border border-border bg-background px-2 py-1.5"
                value={settings[key]}
                onChange={(e) => setSettings({ ...settings, [key]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        <div className="space-y-3">
          {settings.providers.map((p) => (
            <div key={p.id} className="rounded-lg border border-border p-3">
              <label className="flex items-center gap-2 font-medium capitalize">
                <input
                  type="checkbox"
                  checked={p.enabled}
                  onChange={(e) => {
                    const providers = settings.providers.map((x) =>
                      x.id === p.id ? { ...x, enabled: e.target.checked } : x,
                    );
                    setSettings({ ...settings, providers });
                  }}
                />
                {p.id}
              </label>
              <p className="mt-1 text-caption text-muted-foreground">
                {p.configured ? `Key ${p.hint}` : "No API key stored"}
              </p>
              <input
                type="password"
                autoComplete="off"
                placeholder="Paste API key (never shown again)"
                className="mt-2 w-full rounded-md border border-border bg-background px-2 py-1.5"
                value={keys[p.id] ?? ""}
                onChange={(e) => setKeys({ ...keys, [p.id]: e.target.value })}
              />
            </div>
          ))}
        </div>
        <Button type="button" onClick={() => void save()} disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          Save enrichment
        </Button>
      </CardContent>
    </Card>
  );
}

function AiSettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<{
    enabled: boolean;
    useMockProvider: boolean;
    provider: string;
    model: string;
    baseUrl: string;
    monthlyTokenBudget: number;
    monthlyCostBudgetUsd: number;
    requestTimeoutMs: number;
    storePromptsForDebug: boolean;
    keyConfigured: boolean;
    keyHint: string;
  } | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [budget, setBudget] = useState<{
    monthlyTokens: number;
    monthlyTokenBudget: number;
    monthlyCostUsd: number;
    monthlyCostBudgetUsd: number;
  } | null>(null);

  useEffect(() => {
    void fetch("/api/admin/ai-settings")
      .then((r) => r.json())
      .then((d) => {
        setSettings(d.settings);
        setBudget(d.budget);
      })
      .finally(() => setLoading(false));
  }, []);

  async function save() {
    if (!settings) return;
    setSaving(true);
    const res = await fetch("/api/admin/ai-settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...settings,
        apiKey: apiKey.trim() || undefined,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      toast.error("Could not save AI settings");
      return;
    }
    toast.success("AI settings saved");
    setApiKey("");
  }

  if (loading || !settings) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-section-title">AI</CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground">Loading…</CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-section-title">AI</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-caption text-muted-foreground">
          Optional. The deterministic engine is unchanged when this is off or the provider fails.
        </p>
        {budget ? (
          <p className="text-caption text-muted-foreground">
            This month: {budget.monthlyTokens.toLocaleString()} / {budget.monthlyTokenBudget.toLocaleString()}{" "}
            tokens · ${budget.monthlyCostUsd.toFixed(3)} / ${budget.monthlyCostBudgetUsd.toFixed(2)}
          </p>
        ) : null}
        <label className="flex items-center gap-2 text-table">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
          />
          Enable AI enhancer (off by default)
        </label>
        <label className="flex items-center gap-2 text-table">
          <input
            type="checkbox"
            checked={settings.useMockProvider}
            onChange={(e) => setSettings({ ...settings, useMockProvider: e.target.checked })}
          />
          Use mock provider
        </label>
        <label className="grid gap-1">
          <span className="text-caption text-muted-foreground">Provider</span>
          <select
            className="rounded-md border border-border bg-background px-2 py-1.5"
            value={settings.provider}
            onChange={(e) => setSettings({ ...settings, provider: e.target.value })}
          >
            <option value="anthropic">Anthropic</option>
            <option value="openai">OpenAI</option>
            <option value="openai_compatible">OpenAI-compatible (local)</option>
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-caption text-muted-foreground">Model</span>
          <input
            className="rounded-md border border-border bg-background px-2 py-1.5"
            value={settings.model}
            onChange={(e) => setSettings({ ...settings, model: e.target.value })}
          />
        </label>
        {settings.provider === "openai_compatible" ? (
          <label className="grid gap-1">
            <span className="text-caption text-muted-foreground">Base URL</span>
            <input
              className="rounded-md border border-border bg-background px-2 py-1.5"
              value={settings.baseUrl}
              onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })}
              placeholder="http://127.0.0.1:11434/v1"
            />
          </label>
        ) : null}
        <label className="grid gap-1">
          <span className="text-caption text-muted-foreground">
            API key {settings.keyConfigured ? `(${settings.keyHint})` : "(not set)"}
          </span>
          <input
            type="password"
            autoComplete="off"
            className="rounded-md border border-border bg-background px-2 py-1.5"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Paste key (never shown again)"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1">
            <span className="text-caption text-muted-foreground">Monthly token budget</span>
            <input
              type="number"
              className="rounded-md border border-border bg-background px-2 py-1.5"
              value={settings.monthlyTokenBudget}
              onChange={(e) =>
                setSettings({ ...settings, monthlyTokenBudget: Number(e.target.value) })
              }
            />
          </label>
          <label className="grid gap-1">
            <span className="text-caption text-muted-foreground">Monthly cost budget (USD)</span>
            <input
              type="number"
              className="rounded-md border border-border bg-background px-2 py-1.5"
              value={settings.monthlyCostBudgetUsd}
              onChange={(e) =>
                setSettings({ ...settings, monthlyCostBudgetUsd: Number(e.target.value) })
              }
            />
          </label>
        </div>
        <label className="flex items-center gap-2 text-table">
          <input
            type="checkbox"
            checked={settings.storePromptsForDebug}
            onChange={(e) =>
              setSettings({ ...settings, storePromptsForDebug: e.target.checked })
            }
          />
          Store prompts for debugging (purged after 7 days)
        </label>
        <Button type="button" onClick={() => void save()} disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          Save AI
        </Button>
      </CardContent>
    </Card>
  );
}

function SettingsShell({ children }: { children: React.ReactNode }) {
  return <div className="space-y-6">{children}</div>;
}

function VisibilityCard({
  title,
  description,
  selected,
  onSelect,
}: {
  title: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
      )}
    >
      <p className="text-table font-medium">{title}</p>
      <p className="mt-1 text-caption text-muted-foreground">{description}</p>
    </button>
  );
}