import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  applyBounceImport,
  parseBounceCsv,
} from "@/modules/intelligence/bounce-import";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const contentType = request.headers.get("content-type") ?? "";
  let text = "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file required" }, { status: 400 });
    }
    text = await file.text();
  } else {
    text = await request.text();
  }

  const parsed = parseBounceCsv(text);
  if (!parsed.rows.length) {
    return NextResponse.json(
      { error: "No rows", columns: parsed.columns, headers: parsed.headers },
      { status: 400 },
    );
  }

  const summary = await applyBounceImport(auth.session, parsed.rows);
  return NextResponse.json({
    summary,
    columns: parsed.columns,
    headers: parsed.headers,
    rowCount: parsed.rows.length,
  });
}
