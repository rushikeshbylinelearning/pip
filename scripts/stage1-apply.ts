import { prisma } from "../src/lib/db";
import { normalizeName } from "../src/lib/normalize";
import { proposeClearNameRepair } from "../src/modules/intelligence/name-repair";
import { learnPatternsForOrg } from "../src/modules/intelligence/pattern-learn-run";
import { runCheckOrgDomainsJob } from "../src/modules/organizations/check-domains-job";
import { clearGlobalFreqCache } from "../src/modules/intelligence/global-pattern-freq";
import { clearHoldoutCache } from "../src/modules/intelligence/holdout-patterns";

async function applyNameRepairs() {
  const rows = await prisma.prospectEmail.findMany({
    where: {
      pattern: null,
      prospect: { deletedAt: null },
    },
    select: {
      email: true,
      prospectId: true,
      prospect: { select: { firstName: true, lastName: true } },
    },
  });

  const repaired: Array<{
    prospectId: string;
    email: string;
    from: string;
    to: string;
    reason: string;
  }> = [];
  const leftover: Array<{ email: string; first: string; last: string }> = [];

  for (const row of rows) {
    const proposal = proposeClearNameRepair({
      firstName: row.prospect.firstName,
      lastName: row.prospect.lastName,
      email: row.email,
    });
    if (!proposal) {
      leftover.push({
        email: row.email,
        first: row.prospect.firstName,
        last: row.prospect.lastName,
      });
      continue;
    }
    const fullName = `${proposal.firstName} ${proposal.lastName}`.trim();
    await prisma.prospect.update({
      where: { id: row.prospectId },
      data: {
        firstName: proposal.firstName,
        lastName: proposal.lastName,
        fullName,
        normalizedFirst: normalizeName(proposal.firstName),
        normalizedLast: normalizeName(proposal.lastName),
        normalizedFullName: normalizeName(fullName),
      },
    });
    repaired.push({
      prospectId: row.prospectId,
      email: row.email,
      from: `${row.prospect.firstName} ${row.prospect.lastName}`.trim(),
      to: fullName,
      reason: proposal.reason,
    });
  }

  return { repaired, leftover, considered: rows.length };
}

async function relearnAll() {
  const orgs = await prisma.organization.findMany({
    where: { mergedIntoId: null },
    select: { id: true },
  });
  let ok = 0;
  let errors = 0;
  for (const org of orgs) {
    try {
      await learnPatternsForOrg(org.id, "MANUAL");
      ok += 1;
    } catch {
      errors += 1;
    }
  }
  return { orgs: orgs.length, ok, errors };
}

async function main() {
  const step = process.argv[2] ?? "all";
  if (step === "names" || step === "all") {
    const names = await applyNameRepairs();
    console.log("NAME_REPAIRS", JSON.stringify(names, null, 2));
  }
  if (step === "relearn" || step === "all") {
    clearHoldoutCache();
    clearGlobalFreqCache();
    const learned = await relearnAll();
    console.log("RELEARN", JSON.stringify(learned));
  }
  if (step === "mx" || step === "all") {
    const mx = await runCheckOrgDomainsJob({ all: true });
    console.log("MX", JSON.stringify(mx));
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
