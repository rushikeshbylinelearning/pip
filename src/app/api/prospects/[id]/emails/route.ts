import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getProspectById } from "@/modules/prospects/service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_VIEW);
  if (auth.response) return auth.response;
  const session = auth.session;
  const { id } = await params;
  const prospect = await getProspectById(session, id);
  if (!prospect) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const ids = prospect.emails.map((e) => e.id);
  const { prisma } = await import("@/lib/db");
  const history = ids.length
    ? await prisma.emailVerification.findMany({
        where: { prospectEmailId: { in: ids } },
        orderBy: { createdAt: "desc" },
        take: 200,
      })
    : [];
  const byEmail = new Map<string, typeof history>();
  for (const h of history) {
    if (!h.prospectEmailId) continue;
    const list = byEmail.get(h.prospectEmailId) ?? [];
    if (list.length < 20) list.push(h);
    byEmail.set(h.prospectEmailId, list);
  }

  const now = Date.now();
  return NextResponse.json({
    emails: prospect.emails.map((e) => ({
      id: e.id,
      email: e.email,
      status: e.status,
      source: e.source,
      provenance: e.provenance,
      pattern: e.pattern,
      score: e.score,
      isPrimary: e.isPrimary,
      lastVerifiedAt: e.lastVerifiedAt?.toISOString() ?? null,
      nextVerifyAt: e.nextVerifyAt?.toISOString() ?? null,
      stale: e.nextVerifyAt ? e.nextVerifyAt.getTime() <= now : false,
      verificationCount: e.verificationCount,
      history: (byEmail.get(e.id) ?? []).map((h) => ({
        id: h.id,
        createdAt: h.createdAt.toISOString(),
        provider: h.provider,
        result: h.result,
        stage: h.stage,
        subChecks: h.subChecks,
        costCredits: h.costCredits,
        score: h.score,
      })),
    })),
  });
}