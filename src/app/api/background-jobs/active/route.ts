import { requireUserApi } from "@/lib/api-user";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;

  const jobs = await prisma.backgroundJob.findMany({
    where: { status: { in: ["PENDING", "RUNNING"] } },
    orderBy: { createdAt: "desc" },
    take: 3,
    select: {
      id: true,
      type: true,
      status: true,
      total: true,
      processed: true,
      errors: true,
    },
  });

  return NextResponse.json({ jobs });
}