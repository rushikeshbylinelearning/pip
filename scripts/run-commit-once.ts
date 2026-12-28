import { runCommitImport } from "../src/modules/imports/staging/commit-job";
import { prisma } from "../src/lib/db";

const id = process.argv[2] ?? "3745a423-1538-4d2a-b8ff-b64c4bd99d9e";

runCommitImport(id)
  .then(() => console.log("commit finished"))
  .catch((e) => console.error("commit failed", e))
  .finally(() => prisma.$disconnect());