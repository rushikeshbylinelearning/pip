/**
 * Print EXPLAIN ANALYZE for prospect grid search queries.
 * Usage: npm run explain-search -- john
 *        npm run explain-search -- "@somedomain.com"
 */
import { prisma } from "../src/lib/db";
import { explainProspectSearch } from "../src/modules/prospects/grid-query";

async function main() {
  const q = process.argv[2] ?? "john";
  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN", active: true },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!admin) {
    console.error("No admin user — create one with npm run create-admin");
    process.exit(1);
  }

  console.log(`\n=== EXPLAIN ANALYZE: q="${q}" ===\n`);
  const plan = await explainProspectSearch(admin, q);
  console.log(plan);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());