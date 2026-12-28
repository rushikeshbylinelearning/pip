import { backfillImportEmails } from "../src/modules/imports/staging/backfill-import-emails";
import { prisma } from "../src/lib/db";

const importId = process.argv[2];
if (!importId) {
  console.error("Usage: npx tsx scripts/backfill-import-emails.ts <importId>");
  process.exit(1);
}

backfillImportEmails(importId)
  .then((r) => {
    console.log(JSON.stringify(r, null, 2));
  })
  .finally(() => prisma.$disconnect());