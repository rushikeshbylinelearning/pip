import { prisma } from "@/lib/db";

const HEARTBEAT_ID = "singleton";

export async function writeWorkerHeartbeat(): Promise<void> {
  const now = new Date();
  await prisma.workerHeartbeat.upsert({
    where: { id: HEARTBEAT_ID },
    create: { id: HEARTBEAT_ID, lastBeat: now },
    update: { lastBeat: now },
  });
}

export async function getWorkerHeartbeatAgeMs(): Promise<number | null> {
  const row = await prisma.workerHeartbeat.findUnique({
    where: { id: HEARTBEAT_ID },
  });
  if (!row) return null;
  return Date.now() - row.lastBeat.getTime();
}

export const WORKER_HEARTBEAT_STALE_MS = 2 * 60 * 1000;

export function isWorkerHeartbeatHealthy(ageMs: number | null): boolean {
  if (ageMs == null) return false;
  return ageMs <= WORKER_HEARTBEAT_STALE_MS;
}

export async function isWorkerHealthy(): Promise<boolean> {
  return isWorkerHeartbeatHealthy(await getWorkerHeartbeatAgeMs());
}