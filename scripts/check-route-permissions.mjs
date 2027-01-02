import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve("src/app/api");
const PUBLIC = new Set([
  "auth/login/route.ts",
  "auth/logout/route.ts",
  "auth/setup/route.ts",
  "auth/reset/route.ts",
  "health/route.ts",
]);

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (entry.name === "route.ts") acc.push(full);
  }
  return acc;
}

const missing = [];
for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file).replaceAll("\\", "/");
  if (PUBLIC.has(rel)) continue;
  const source = fs.readFileSync(file, "utf8");
  const methods = [...source.matchAll(/export async function (GET|POST|PATCH|PUT|DELETE)/g)].map(
    (m) => m[1],
  );
  for (const method of methods) {
    const block = source.split(`export async function ${method}`)[1] ?? "";
    const next = block.split("export async function ")[0] ?? block;
    if (
      !next.includes("withPermission(") &&
      !next.includes("withAnyPermission(") &&
      !next.includes("withAuth(")
    ) {
      missing.push(`${rel} ${method}`);
    }
  }
}

if (missing.length) {
  console.error("API routes missing a permission check:\n" + missing.join("\n"));
  process.exit(1);
}
console.log("All API routes have a permission check.");
