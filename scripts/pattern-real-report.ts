import { prisma } from "../src/lib/db";
import {
  learnPatternsForOrg,
  summarizePatternLandscape,
} from "../src/modules/intelligence/patterns";

async function main() {
  const orgs = await prisma.organization.findMany({
    where: {
      domain: { not: { startsWith: "synth-org-" } },
      prospects: {
        some: {
          emails: { some: { status: { notIn: ["INVALID", "BOUNCED"] } } },
        },
      },
    },
    select: { id: true, name: true, domain: true },
  });
  console.log("Non-synthetic orgs with emails:", orgs.length);
  for (const org of orgs) {
    await learnPatternsForOrg(org.id);
  }
  const withPatterns = await prisma.emailPattern.groupBy({
    by: ["pattern"],
    where: {
      organization: { domain: { not: { startsWith: "synth-org-" } } },
    },
    _sum: { matchCount: true },
    _count: { _all: true },
  });
  console.log("\nReal-data pattern rows:");
  for (const row of withPatterns.sort(
    (a, b) => (b._sum.matchCount ?? 0) - (a._sum.matchCount ?? 0),
  )) {
    console.log(
      `  ${row.pattern}: ${row._sum.matchCount} weighted matches (${row._count._all} org-pattern rows)`,
    );
  }
  const summary = await summarizePatternLandscape();
  console.log("\nFull DB landscape (includes synthetic):");
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());