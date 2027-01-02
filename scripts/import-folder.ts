import path from "node:path";

import { runFolderImport } from "@/modules/imports/folder-import/run-folder-import";
import { prisma } from "@/lib/db";

async function main() {
  const args = process.argv.slice(2);
  let folderArg: string | undefined;
  let importId: string | undefined;
  let mode: "dry-run" | "commit" = "dry-run";

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--commit") mode = "commit";
    else if (arg === "--dry-run") mode = "dry-run";
    else if (arg === "--import-id") importId = args[++i];
    else if (arg.startsWith("--import-id=")) {
      importId = arg.slice("--import-id=".length);
    } else if (!arg.startsWith("--")) folderArg = arg;
  }

  if (!folderArg) {
    console.error(
      'Usage: npm run import:folder -- "<folder path>" [--dry-run|--commit] [--import-id <uuid>]',
    );
    process.exit(1);
  }

  const folderPath = path.resolve(folderArg);
  const result = await runFolderImport({ folderPath, mode, importId });
  console.log("\n" + result.summary);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());