import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  getVerificationSettings,
  saveVerificationSettings,
  toPublicSettings,
  type VerificationSettingsPatch,
} from "@/modules/intelligence/verification-settings";
import { getBudgetSnapshot } from "@/modules/intelligence/verification-budget";
import { NextResponse } from "next/server";
import { z } from "zod";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.SETTINGS_MANAGE);
  if (auth.response) return auth.response;
  const settings = await getVerificationSettings();
  const budget = await getBudgetSnapshot(settings, auth.session.id);
  return NextResponse.json({ settings: toPublicSettings(settings), budget });
}

const patchSchema = z.object({
  useMockProvider: z.boolean().optional(),
  order: z.array(z.enum(["hunter", "zerobounce", "neverbounce"])).optional(),
  monthlyCreditBudget: z.number().min(0).optional(),
  dailyCap: z.number().min(0).optional(),
  perUserDailyCap: z.number().min(0).optional(),
  reVerifyDays: z.number().min(1).max(365).optional(),
  verifyBeforeOutreach: z.boolean().optional(),
  providers: z
    .record(
      z.enum(["hunter", "zerobounce", "neverbounce"]),
      z.object({
        enabled: z.boolean().optional(),
        apiKey: z.string().nullable().optional(),
        clearKey: z.boolean().optional(),
      }),
    )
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
  const saved = await saveVerificationSettings(
    parsed.data as VerificationSettingsPatch,
  );
  return NextResponse.json({ settings: toPublicSettings(saved) });
}
