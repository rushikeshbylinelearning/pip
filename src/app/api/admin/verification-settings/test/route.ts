import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { buildProvider } from "@/modules/intelligence/providers/verification";
import { MockProvider } from "@/modules/intelligence/providers/verification/mock";
import {
  getVerificationSettings,
  type ProviderId,
} from "@/modules/intelligence/verification-settings";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  provider: z.enum(["hunter", "zerobounce", "neverbounce", "mock"]),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.SETTINGS_MANAGE);
  if (auth.response) return auth.response;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (parsed.data.provider === "mock") {
    const health = await new MockProvider().health();
    return NextResponse.json({ health });
  }
  const settings = await getVerificationSettings();
  const provider = buildProvider(parsed.data.provider as ProviderId, settings);
  if (!provider) {
    return NextResponse.json(
      { error: "Provider not configured" },
      { status: 400 },
    );
  }
  try {
    const health = await provider.health();
    return NextResponse.json({ health });
  } catch (err) {
    return NextResponse.json({
      health: {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      },
    });
  }
}
