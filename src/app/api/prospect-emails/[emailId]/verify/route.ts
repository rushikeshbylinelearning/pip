import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { runVerifyOnProspectEmail } from "@/modules/intelligence/prospect-email-verify";
import { orderedProviders } from "@/modules/intelligence/providers/verification";
import { getVerificationSettings } from "@/modules/intelligence/verification-settings";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ emailId: string }> };

export async function GET() {
  const auth = await withPermission(PERMISSIONS.EMAILS_VERIFY);
  if (auth.response) return auth.response;
  if (!(await isPaidEnrichmentEnabled())) {
    return NextResponse.json({ costCredits: 0, provider: "local" });
  }
  const settings = await getVerificationSettings();
  const providers = orderedProviders(settings);
  return NextResponse.json({
    costCredits: providers[0]?.costPerCheck ?? 1,
    provider: providers[0]?.name ?? null,
  });
}

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.EMAILS_VERIFY);
  if (auth.response) return auth.response;
  const session = auth.session;

  const { emailId } = await params;
  let force = false;
  try {
    const json = (await request.json()) as { force?: boolean };
    force = json.force === true;
  } catch {
    force = false;
  }
  const paid = await isPaidEnrichmentEnabled();
  const result = await runVerifyOnProspectEmail(session, emailId, {
    trigger: "user",
    force,
    providers: paid ? undefined : [],
  });
  if (!result.ok) {
    const status = result.error === "NOT_FOUND" ? 404 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json(result);
}
