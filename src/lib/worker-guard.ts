import { isWorkerHealthy } from "@/modules/worker/heartbeat";
import { NextResponse } from "next/server";

export async function requireWorkerOnline():
  Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  const healthy = await isWorkerHealthy();
  if (!healthy) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Background worker is offline. Imports and async jobs are paused.",
        },
        { status: 503 },
      ),
    };
  }
  return { ok: true };
}