import { requireUserApi } from "@/lib/api-user";
import { runVerifyOnProspectEmail } from "@/modules/intelligence/prospect-email-verify";
import { orderedProviders } from "@/modules/intelligence/providers/verification";
import { getVerificationSettings } from "@/modules/intelligence/verification-settings";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ emailId: string }> };

export async function GET() {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const settings = await getVerificationSettings();
  const providers = orderedProviders(settings);
  return NextResponse.json({
    costCredits: providers[0]?.costPerCheck ?? 1,
    provider: providers[0]?.name ?? null,
  });
}

export async function POST(request: Request, { params }: Params) {
  const auth = await requireUserApi();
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
  const result = await runVerifyOnProspectEmail(session, emailId, {
    trigger: "user",
    force,
  });
  if (!result.ok) {
    const status = result.error === "NOT_FOUND" ? 404 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json(result);
}
