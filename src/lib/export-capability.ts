import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

export async function userCanExport(session: SessionUser): Promise<boolean> {
  if (session.role === "ADMIN") return true;
  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { canExport: true },
  });
  return user?.canExport === true;
}

type ExportOk = { session: SessionUser; response: null };
type ExportErr = { session: null; response: NextResponse };

export async function requireExportApi(): Promise<ExportOk | ExportErr> {
  const { requireUserApi } = await import("@/lib/api-user");
  const auth = await requireUserApi();
  if (auth.response) return { session: null, response: auth.response };
  if (!(await userCanExport(auth.session))) {
    return {
      session: null,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  return { session: auth.session, response: null };
}