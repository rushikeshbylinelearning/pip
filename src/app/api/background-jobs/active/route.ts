import { withAuth } from "@/lib/with-permission";
import { listVisibleActiveJobs } from "@/lib/job-access";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withAuth();
  if (auth.response) return auth.response;

  const jobs = await listVisibleActiveJobs(auth.session);
  return NextResponse.json({ jobs });
}
