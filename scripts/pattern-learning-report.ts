/**
 * Runs pattern learning and prints summary stats (synthetic + real).
 * Usage: npm run pattern-report
 *   npm run pattern-report -- --synth-only
 *   npm run pattern-report -- --limit-orgs 500
 */
import { prisma } from "../src/lib/db";
import {
  learnPatternsForOrg,
  summarizePatternLandscape,
} from "../src/modules/intelligence/patterns";

const synthOnly = process.argv.includes("--synth-only");
const limitArg = process.argv.find((a) => a.startsWith("--limit-orgs="));
const limitOrgs = limitArg ? Number(limitArg.split("=")[1]) : undefined;

async function main() {
  const where = synthOnly
    ? { domain: { startsWith: "synth-org-" } }
    : { domain: { not: null } };

  const orgs = await prisma.organization.findMany({
    where: {
      ...where,
      prospects: {
        some: { emails: { some: { status: { notIn: ["INVALID", "BOUNCED"] } } } },
      },
    },
    select: { id: true, domain: true },
    orderBy: { id: "asc" },
    take: limitOrgs,
  });

  console.log(`Learning patterns for ${orgs.length} orgs…`);
  let i = 0;
  for (const org of orgs) {
    await learnPatternsForOrg(org.id);
    i++;
    if (i % 100 === 0 || i === orgs.length) {
      console.log(`  ${i}/${orgs.length}`);
    }
  }

  if (synthOnly) {
    const dist = await prisma.emailPattern.groupBy({
      by: ["pattern"],
      where: {
        organization: { domain: { startsWith: "synth-org-" } },
      },
      _sum: { matchCount: true },
      _count: { id: true },
    });
    const totalMatches = dist.reduce((s, d) => s + (d._sum.matchCount ?? 0), 0);
    const firstLast = dist.find((d) => d.pattern === "first.last");
    const firstLastMatches = firstLast?._sum.matchCount ?? 0;
    const pct =
      totalMatches > 0 ? (100 * firstLastMatches) / totalMatches : 0;
    console.log("\nSynthetic match distribution (weighted counts):");
    for (const d of dist.sort(
      (a, b) => (b._sum.matchCount ?? 0) - (a._sum.matchCount ?? 0),
    )) {
      console.log(
        `  ${d.pattern}: ${d._sum.matchCount} (${d._count.id} org rows)`,
      );
    }
    console.log(`\nfirst.last share of weighted matches: ${pct.toFixed(1)}%`);
    console.log("(seed targets ~70% first.last local parts)");
  }

  const summary = await summarizePatternLandscape();
  console.log("\nGlobal landscape:");
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());