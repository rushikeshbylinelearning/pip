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

export async function isWorkerHealthy(): Promise<boolean> {
  const age = await getWorkerHeartbeatAgeMs();
  if (age == null) return false;
  return age <= WORKER_HEARTBEAT_STALE_MS;
}