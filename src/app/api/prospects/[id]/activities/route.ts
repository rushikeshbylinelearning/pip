import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { listActivities, logActivity } from "@/modules/activity/service";
import { getProspectById } from "@/modules/prospects/service";
import { ActivityType } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

const postSchema = z.object({
  type: z.nativeEnum(ActivityType),
  campaignId: z.string().uuid().nullable().optional(),
  emailAccount: z.string().max(200).nullable().optional(),
  subject: z.string().max(500).nullable().optional(),
  body: z.string().max(20_000).nullable().optional(),
  occurredAt: z.string().min(1),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ACTIVITIES_VIEW);
  if (auth.response) return auth.response;
  const session = auth.session;
  const { id } = await params;
  const prospect = await getProspectById(session, id);
  if (!prospect) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const cursor = new URL(request.url).searchParams.get("cursor") ?? undefined;
  const data = await listActivities(id, cursor);
  return NextResponse.json(data);
}

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ACTIVITIES_CREATE);
  if (auth.response) return auth.response;
  const session = auth.session;
  const { id } = await params;
  const json = await request.json();
  const parsed = postSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const allowed: ActivityType[] = [
    ActivityType.EMAIL_SENT,
    ActivityType.EMAIL_RECEIVED,
    ActivityType.CALL,
    ActivityType.MEETING,
    ActivityType.NOTE,
  ];
  if (!allowed.includes(parsed.data.type)) {
    return NextResponse.json({ error: "Invalid activity type" }, { status: 400 });
  }

  const result = await logActivity(session, {
    prospectId: id,
    type: parsed.data.type,
    campaignId: parsed.data.campaignId,
    emailAccount: parsed.data.emailAccount,
    subject: parsed.data.subject,
    body: parsed.data.body,
    occurredAt: new Date(parsed.data.occurredAt),
  });

  if (!result.ok) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ activityId: result.activityId });
}