import { requireUserApi } from "@/lib/api-user";
import { listOrganizationsWithPatternStats } from "@/modules/intelligence/patterns";
import { NextResponse } from "next/server";
import { z } from "zod";

const querySchema = z.object({
  q: z.string().optional(),
  catchAll: z.enum(["true", "false"]).optional(),
  importId: z.string().uuid().optional(),
  skip: z.coerce.number().int().min(0).optional(),
  take: z.coerce.number().int().min(1).max(200).optional(),
});

export async function GET(request: Request) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = querySchema.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  const result = await listOrganizationsWithPatternStats({
    ...parsed.data,
    catchAll: parsed.data.catchAll === "true",
  });
  return NextResponse.json(result);
}