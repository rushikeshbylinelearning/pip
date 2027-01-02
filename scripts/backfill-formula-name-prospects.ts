/**
 * Fixes prospects whose firstName/lastName were stored as formula-cell JSON.
 * Run: npx tsx scripts/backfill-formula-name-prospects.ts [--dry-run]
 */
import { prisma } from "@/lib/db";
import { normalizeName } from "@/lib/normalize";
import {
  displayProspectNamePart,
} from "@/modules/imports/staging/normalize-row";

const dryRun = process.argv.includes("--dry-run");

function needsFix(value: string): boolean {
  const t = value.trim();
  return t.startsWith("{") && t.includes('"result"');
}

async function main() {
  const prospects = await prisma.prospect.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      version: true,
    },
  });

  let updated = 0;
  for (const p of prospects) {
    const nextFirst = displayProspectNamePart(p.firstName);
    const nextLast = displayProspectNamePart(p.lastName);
  if (
      !needsFix(p.firstName) &&
      !needsFix(p.lastName) &&
      nextFirst === p.firstName &&
      nextLast === p.lastName
    ) {
      continue;
    }
    if (dryRun) {
      console.log(
        `${p.id}: "${p.firstName}" / "${p.lastName}" → "${nextFirst}" / "${nextLast}"`,
      );
      updated++;
      continue;
    }
    await prisma.prospect.update({
      where: { id: p.id },
      data: {
        firstName: nextFirst || p.firstName,
        lastName: nextLast || p.lastName,
        normalizedFirst: normalizeName(nextFirst || p.firstName),
        normalizedLast: normalizeName(nextLast || p.lastName),
        version: { increment: 1 },
      },
    });
    updated++;
  }

  console.log(
    dryRun
      ? `Would update ${updated} prospect(s). Re-run without --dry-run to apply.`
      : `Updated ${updated} prospect(s).`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());