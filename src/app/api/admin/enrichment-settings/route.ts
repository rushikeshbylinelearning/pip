import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  getEnrichmentSettings,
  saveEnrichmentSettings,
  toPublicEnrichmentSettings,
  type EnrichmentSettingsPatch,
} from "@/modules/intelligence/enrichment-settings";
import { getEnrichmentBudgetSnapshot } from "@/modules/intelligence/enrichment-budget";
import { NextResponse } from "next/server";
import { z } from "zod";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.SETTINGS_MANAGE);
  if (auth.response) return auth.response;
  const settings = await getEnrichmentSettings();
  const budget = await getEnrichmentBudgetSnapshot(settings, auth.session.id);
  return NextResponse.json({
    settings: toPublicEnrichmentSettings(settings),
    budget,
  });
}

const patchSchema = z.object({
  useMockProvider: z.boolean().optional(),
  order: z.array(z.enum(["hunter", "prospeo", "dropcontact"])).optional(),
  monthlyCreditBudget: z.number().min(0).optional(),
  dailyCap: z.number().min(0).optional(),
  perUserDailyCap: z.number().min(0).optional(),
  sendLinkedinUrl: z.boolean().optional(),
  verifyBeforeAccepting: z.boolean().optional(),
  providers: z
    .object({
      hunter: z
        .object({
          enabled: z.boolean().optional(),
          apiKey: z.string().nullable().optional(),
          clearKey: z.boolean().optional(),
        })
        .optional(),
      prospeo: z
        .object({
          enabled: z.boolean().optional(),
          apiKey: z.string().nullable().optional(),
          clearKey: z.boolean().optional(),
        })
        .optional(),
      dropcontact: z
        .object({
          enabled: z.boolean().optional(),
          apiKey: z.string().nullable().optional(),
          clearKey: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
});

export async function PATCH(request: Request) {
  const auth = await withPermission(PERMISSIONS.SETTINGS_MANAGE);
  if (auth.response) return auth.response;
  const json = await request.json();
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const saved = await saveEnrichmentSettings(parsed.data as EnrichmentSettingsPatch);
  return NextResponse.json({ settings: toPublicEnrichmentSettings(saved) });
}
