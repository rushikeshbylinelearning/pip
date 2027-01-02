import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  createCampaign,
  listCampaignsWithStats,
} from "@/modules/campaigns/service";
import { NextResponse } from "next/server";
import { z } from "zod";

const createSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
});

export async function GET() {
  const auth = await withPermission(PERMISSIONS.CAMPAIGNS_VIEW);
  if (auth.response) return auth.response;
  const campaigns = await listCampaignsWithStats(auth.session);
  return NextResponse.json({ campaigns });
}

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.CAMPAIGNS_CREATE);
  if (auth.response) return auth.response;
  const json = await request.json();
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  try {
    const campaign = await createCampaign(parsed.data);
    return NextResponse.json({ campaign });
  } catch {
    return NextResponse.json({ error: "Name already exists" }, { status: 409 });
  }
}