import { prisma } from "@/lib/db";
import { beginApiTiming } from "@/lib/perf-timing";
import {
  isWorkerHealthy,
  WORKER_HEARTBEAT_STALE_MS,
  getWorkerHeartbeatAgeMs,
} from "@/modules/worker/heartbeat";
import { NextResponse } from "next/server";

export async function GET() {
  await beginApiTiming();
  let dbOk = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;
  } catch {
    dbOk = false;
  }

  const workerOk = await isWorkerHealthy();
  const workerAgeMs = await getWorkerHeartbeatAgeMs();

  const ok = dbOk && workerOk;

  return NextResponse.json(
    {
      ok,
      db: dbOk,
      worker: workerOk,
      workerAgeMs,
      workerStaleAfterMs: WORKER_HEARTBEAT_STALE_MS,
    },
    { status: ok ? 200 : 503 },
  );
}