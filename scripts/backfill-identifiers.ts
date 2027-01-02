import { backfillIdentifiersBatch } from "../src/modules/prospects/identifiers";
import { enqueue, initQueue, JOB_BACKFILL_IDENTIFIERS } from "../src/lib/queue";

async function main() {
  const useWorker = process.argv.includes("--worker");
  if (useWorker) {
    await initQueue();
    await enqueue(JOB_BACKFILL_IDENTIFIERS, {});
    console.log("Enqueued backfill-identifiers job");
    process.exit(0);
  }

  let after: string | null = null;
  let total = 0;
  for (;;) {
    const batch = await backfillIdentifiersBatch(after, 500);
    total += batch.processed;
    if (!batch.processed) break;
    after = batch.lastId;
    console.log(`Processed ${total} prospects…`);
  }
  console.log(`Done. ${total} prospects updated.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});