import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  getAiSettings,
  saveAiSettings,
  toPublicAiSettings,
  type AiSettingsPatch,
} from "@/modules/intelligence/ai-settings";
import { getAiBudgetSnapshot } from "@/modules/intelligence/ai/budget";
import { NextResponse } from "next/server";
import { z } from "zod";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.AI_SETTINGS_MANAGE);
  if (auth.response) return auth.response;
  const settings = await getAiSettings();
  const budget = await getAiBudgetSnapshot(settings);
  return NextResponse.json({ settings: toPublicAiSettings(settings), budget });
}

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  useMockProvider: z.boolean().optional(),
  provider: z.enum(["anthropic", "openai", "openai_compatible"]).optional(),
  model: z.string().min(1).optional(),
  apiKey: z.string().nullable().optional(),
  clearKey: z.boolean().optional(),
  baseUrl: z.string().optional(),
  monthlyTokenBudget: z.number().min(0).optional(),
  monthlyCostBudgetUsd: z.number().min(0).optional(),
  requestTimeoutMs: z.number().min(1000).max(60_000).optional(),
  storePromptsForDebug: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const auth = await withPermission(PERMISSIONS.AI_SETTINGS_MANAGE);
  if (auth.response) return auth.response;
  const json = await request.json();
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const saved = await saveAiSettings(parsed.data as AiSettingsPatch);
  return NextResponse.json({ settings: toPublicAiSettings(saved) });
}
