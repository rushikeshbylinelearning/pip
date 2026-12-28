import fs from "node:fs";
import path from "node:path";

const root = path.join(process.cwd(), "src/app/api");
const skip = new Set([
  "health/route.ts",
  "auth/login/route.ts",
  "auth/logout/route.ts",
]);

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name === "route.ts") out.push(p);
  }
  return out;
}

const blockRe =
  /const session = await getSession\(\);\s*if \(!session\) \{\s*return NextResponse\.json\(\{ error: "Unauthorized" \}, \{ status: 401 \}\);\s*\}/g;

for (const file of walk(root)) {
  const rel = path.relative(root, file).replace(/\\/g, "/");
  if (skip.has(rel)) continue;
  let t = fs.readFileSync(file, "utf8");
  if (t.includes("requireAdminApi") || t.includes("requireUserApi")) continue;
  if (!t.includes("getSession")) continue;
  t = t.replace(/import \{ getSession \} from "@\/lib\/auth";\n/, "");
  if (!t.includes("requireUserApi")) {
    t = `import { requireUserApi } from "@/lib/api-user";\n${t}`;
  }
  if (!blockRe.test(t)) continue;
  t = t.replace(
    blockRe,
    "const auth = await requireUserApi();\n  if (auth.response) return auth.response;",
  );
  fs.writeFileSync(file, t);
  console.log("patched", rel);
}