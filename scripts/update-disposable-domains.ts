/**
 * Refresh src/modules/intelligence/data/disposable-domains.json
 * from the public disposable-email-domains blocklist.
 *
 * Usage: npx tsx scripts/update-disposable-domains.ts
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";

const SOURCE =
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/master/disposable_email_blocklist.conf";

const OUT = path.resolve(
  process.cwd(),
  "src/modules/intelligence/data/disposable-domains.json",
);

async function main() {
  const res = await fetch(SOURCE);
  if (!res.ok) {
    throw new Error(`Failed to fetch blocklist: ${res.status}`);
  }
  const text = await res.text();
  const domains = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((l) => l.trim().toLowerCase())
        .filter((l) => l && !l.startsWith("#") && l.includes(".")),
    ),
  ].sort();
  await writeFile(OUT, `${JSON.stringify(domains, null, 2)}\n`, "utf8");
  console.log(`Wrote ${domains.length} domains to ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
