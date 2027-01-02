import fs from "node:fs";
import path from "node:path";

const root = path.join(process.cwd(), "src/app/api");

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name === "route.ts") out.push(p);
  }
  return out;
}

for (const file of walk(root)) {
  let t = fs.readFileSync(file, "utf8");
  if (!t.includes("const session = auth.session;")) continue;
  const withoutSession = t.replace(/\n  const session = auth\.session;/g, "");
  const usesSession = /\bsession\b/.test(
    withoutSession.replace(/auth\.session/g, ""),
  );
  if (!usesSession) {
    fs.writeFileSync(file, withoutSession);
    console.log("stripped", path.relative(root, file));
  }
}