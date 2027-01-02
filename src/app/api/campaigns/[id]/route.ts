import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getCampaignById, updateCampaign } from "@/modules/campaigns/service";
import { NextResponse } from "next/server";
import { z } from "zod";

const patchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).nullable().optional(),
  active: z.boolean().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.CAMPAIGNS_VIEW);
  if (auth.response) return auth.response;
  const { id } = await params;
  const campaign = await getCampaignById(id);
  if (!campaign) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ campaign });
}

export async function PATCH(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.CAMPAIGNS_EDIT);
  if (auth.response) return auth.response;
  const { id } = await params;
  const json = await request.json();
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  try {
    const campaign = await updateCampaign(id, parsed.data);
    return NextResponse.json({ campaign });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}