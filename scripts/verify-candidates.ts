import { prisma } from "../src/lib/db";
import { generateCandidates } from "../src/modules/intelligence/candidates";
import { learnPatternsForOrg } from "../src/modules/intelligence/patterns";

async function main() {
  const org = await prisma.organization.findFirst({
    where: { domain: { startsWith: "synth-org-" } },
    orderBy: { domain: "asc" },
  });
  if (!org?.domain) throw new Error("No synthetic org");
  await learnPatternsForOrg(org.id);

  const candidates = await generateCandidates({
    first: "James",
    last: "Smith",
    domain: org.domain,
    organizationId: org.id,
  });
  const top = candidates[0];
  console.log("Top candidate:", top);
  if (top?.pattern !== "first.last") {
    throw new Error(`Expected first.last at #1, got ${top?.pattern}`);
  }
  if (top.label !== "LIKELY") {
    throw new Error(`Expected LIKELY label, got ${top.label} score=${top.score}`);
  }
  console.log("OK");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());