import { prisma } from "../src/lib/db";
import { evaluateHoldoutAccuracy } from "../src/modules/intelligence/evaluate-engine";

async function main() {
  const label = process.argv[2] ?? "run";
  const result = await evaluateHoldoutAccuracy({ persistRun: true, skipAi: true });
  console.log(
    JSON.stringify(
      {
        label,
        ...result,
        top1Pct: +(result.top1 * 100).toFixed(1),
        top3Pct: +(result.top3 * 100).toFixed(1),
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
