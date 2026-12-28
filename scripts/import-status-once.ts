import { prisma } from "../src/lib/db";
import { computeImportLiveProgress } from "../src/modules/imports/live-progress";

const id = process.argv[2] ?? "3745a423-1538-4d2a-b8ff-b64c4bd99d9e";

async function main() {
  const imp = await prisma.import.findUnique({
    where: { id },
    include: { files: true },
  });
  if (!imp) {
    console.log("Import not found");
    return;
  }
  const live = await computeImportLiveProgress(imp, imp.files);
  const stagingBreakdown = await prisma.importStagingRow.groupBy({
    by: ["committed", "status"],
    _count: true,
    where: { importId: id },
  });
  console.log(
    JSON.stringify(
      {
        id: imp.id,
        name: imp.name,
        status: imp.status,
        currentStage: imp.currentStage,
        totalRows: imp.totalRows,
        processedRows: imp.processedRows,
        checkpoint: imp.checkpoint,
        stageStartedAt: imp.stageStartedAt,
        files: imp.files.map((f) => ({
          originalName: f.originalName,
          status: f.status,
          chunks: `${f.receivedChunks.length}/${f.totalChunks}`,
          sizeBytes: f.sizeBytes.toString(),
        })),
        liveProgress: live,
        stagingBreakdown,
      },
      null,
      2,
    ),
  );
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    void prisma.$disconnect();
    process.exit(1);
  });