import {
  JOB_ANALYZE_IMPORT,
  JOB_COMMIT_IMPORT,
  JOB_IMPORT_HOUSEKEEPING,
  JOB_LEARN_PATTERNS,
  JOB_GENERATE_CANDIDATES,
  JOB_VERIFY_EMAILS,
  JOB_DEDUP_SCAN,
  JOB_BACKFILL_IDENTIFIERS,
  JOB_PROSPECT_EXPORT,
  JOB_CHECK_ORG_DOMAINS,
  JOB_ORG_DEDUP_SCAN,
  JOB_RELEARN_CHANGED_ORGS,
  JOB_REVERIFY_STALE,
  JOB_ENRICH_PROSPECTS,
  JOB_EVALUATE_ENGINE,
  JOB_LEARN_PATTERNS_ALL,
  JOB_LEARN_PATTERNS_ORG,
  JOB_UNDO_IMPORT,
  JOB_UNDO_IMPORT_FILE,
  JOB_VALIDATE_IMPORT,
  JOB_ANALYZE_IMPORT_FILE,
  JOB_EXTRACT_ZIP,
  attachRegisteredHandlers,
  enqueue,
  ensureQueue,
  initQueue,
  registerHandler,
  stopQueue,
} from "@/lib/queue";
import {
  runAnalyzeImport,
  runAnalyzeImportFile,
  requestAnalyzeShutdown,
} from "@/modules/imports/analyze-runner";
import { runExtractZipJob } from "@/modules/imports/extract-zip-job";
import { runUndoImportFile } from "@/modules/imports/staging/undo-file-job";
import { runCommitImport, requestCommitShutdown } from "@/modules/imports/staging/commit-job";
import { runImportHousekeeping } from "@/modules/imports/staging/housekeeping";
import { runLearnPatternsForImport } from "@/modules/imports/staging/learn-patterns";
import { runGenerateCandidatesJob } from "@/modules/intelligence/generate-candidates-job";
import { runVerifyEmailsJob } from "@/modules/intelligence/verify-emails-job";
import {
  runLearnPatternsAll,
  runLearnPatternsOrg,
} from "@/modules/intelligence/learn-patterns-jobs";
import { runUndoImport, requestUndoShutdown } from "@/modules/imports/staging/undo-job";
import { runValidateImport, requestValidateShutdown } from "@/modules/imports/staging/validate-job";
import { prisma } from "@/lib/db";
import { writeWorkerHeartbeat } from "@/modules/worker/heartbeat";
import { runDedupScan } from "@/modules/prospects/dedup-scan-job";
import { backfillIdentifiersBatch } from "@/modules/prospects/identifiers";
import {
  resumeStalledProspectExports,
  runProspectExportJob,
} from "@/modules/prospects/prospect-export-job";
import { runCheckOrgDomainsJob } from "@/modules/organizations/check-domains-job";
import { runOrgDedupScan } from "@/modules/organizations/dedup-scan-job";
import { runRelearnChangedOrgs } from "@/modules/intelligence/relearn-changed-orgs-job";
import { runReverifyStaleJob } from "@/modules/intelligence/reverify-stale-job";
import { runEnrichProspectsJob } from "@/modules/intelligence/enrich-job";
import { runEvaluateEngineJob } from "@/modules/intelligence/evaluate-engine";

registerHandler<{ importId: string }>(JOB_ANALYZE_IMPORT, async ({ importId }) => {
  await runAnalyzeImport(importId);
});

registerHandler<{ importId: string; fileId: string }>(
  JOB_ANALYZE_IMPORT_FILE,
  async ({ importId, fileId }) => {
    await runAnalyzeImportFile(importId, fileId);
  },
);

registerHandler<{ importId: string; fileId: string }>(
  JOB_EXTRACT_ZIP,
  async ({ importId, fileId }) => {
    await runExtractZipJob(importId, fileId);
  },
);

registerHandler<{ importId: string; fileId: string }>(
  JOB_UNDO_IMPORT_FILE,
  async ({ importId, fileId }) => {
    await runUndoImportFile(importId, fileId);
  },
);

registerHandler<{ importId: string }>(JOB_VALIDATE_IMPORT, async ({ importId }) => {
  await runValidateImport(importId);
});

registerHandler<{ importId: string }>(JOB_COMMIT_IMPORT, async ({ importId }) => {
  await runCommitImport(importId);
});

registerHandler<{ importId: string }>(JOB_UNDO_IMPORT, async ({ importId }) => {
  await runUndoImport(importId);
});

registerHandler(JOB_IMPORT_HOUSEKEEPING, async () => {
  await runImportHousekeeping();
});

registerHandler<{ importId: string }>(JOB_LEARN_PATTERNS, async ({ importId }) => {
  await runLearnPatternsForImport(importId);
});

registerHandler<{ orgId: string }>(JOB_LEARN_PATTERNS_ORG, async ({ orgId }) => {
  await runLearnPatternsOrg(orgId);
});

registerHandler<{ backgroundJobId: string }>(JOB_LEARN_PATTERNS_ALL, async (payload) => {
  await runLearnPatternsAll(payload);
});

registerHandler<{ backgroundJobId: string }>(JOB_GENERATE_CANDIDATES, async (payload) => {
  await runGenerateCandidatesJob(payload);
});

registerHandler<{ backgroundJobId: string }>(JOB_VERIFY_EMAILS, async (payload) => {
  await runVerifyEmailsJob(payload);
});

registerHandler<{
  backgroundJobId?: string;
  organizationId?: string;
}>(JOB_DEDUP_SCAN, async (payload) => {
  await runDedupScan(payload);
  if (payload.backgroundJobId) {
    await prisma.backgroundJob.update({
      where: { id: payload.backgroundJobId },
      data: { status: "COMPLETED" },
    });
  }
});

registerHandler<{ afterId?: string | null }>(JOB_BACKFILL_IDENTIFIERS, async (payload) => {
  await backfillIdentifiersBatch(payload.afterId ?? null, 1000);
});

registerHandler(JOB_CHECK_ORG_DOMAINS, async () => {
  await runCheckOrgDomainsJob();
});

registerHandler(JOB_ORG_DEDUP_SCAN, async () => {
  await runOrgDedupScan();
});

registerHandler(JOB_RELEARN_CHANGED_ORGS, async () => {
  await runRelearnChangedOrgs();
});

registerHandler(JOB_REVERIFY_STALE, async () => {
  await runReverifyStaleJob();
});

registerHandler<{ backgroundJobId: string }>(JOB_ENRICH_PROSPECTS, async (payload) => {
  await runEnrichProspectsJob(payload);
});

registerHandler<{ backgroundJobId: string }>(JOB_EVALUATE_ENGINE, async (payload) => {
  await runEvaluateEngineJob(payload);
});

registerHandler<{
  exportId: string;
  backgroundJobId?: string;
  userId?: string;
  session?: import("@/lib/auth").SessionUser;
  request: import("@/modules/prospects/export-service").ProspectExportRequest;
  ids?: string[];
  filter?: import("@/modules/prospects/export-service").ProspectExportRequest["filter"];
}>(JOB_PROSPECT_EXPORT, async (payload) => {
  await runProspectExportJob(payload);
});

async function resumeStalledJobs() {
  try {
    const analyzing = await prisma.import.findMany({
      where: { status: "ANALYZING" },
      select: { id: true },
    });
    for (const row of analyzing) {
      await enqueue(
        JOB_ANALYZE_IMPORT,
        { importId: row.id },
        { singletonKey: `analyze-${row.id}` },
      );
    }

    const validating = await prisma.import.findMany({
      where: { status: "VALIDATING" },
      select: { id: true },
    });
    for (const row of validating) {
      await enqueue(
        JOB_VALIDATE_IMPORT,
        { importId: row.id },
        { singletonKey: `validate-${row.id}` },
      );
    }

    const importing = await prisma.import.findMany({
      where: { status: { in: ["IMPORTING", "PAUSED"] } },
      select: { id: true, status: true },
    });
    for (const row of importing) {
      if (row.status === "IMPORTING") {
        await enqueue(
          JOB_COMMIT_IMPORT,
          { importId: row.id },
          { singletonKey: `commit-${row.id}` },
        );
      }
    }
  } catch (error) {
    console.warn(
      "[worker] Could not resume jobs (run prisma migrate?):",
      error instanceof Error ? error.message : error,
    );
  }
}

async function scheduleHousekeeping() {
  try {
    const boss = await initQueue();
    await ensureQueue(JOB_IMPORT_HOUSEKEEPING);
    await boss.schedule(JOB_IMPORT_HOUSEKEEPING, "0 3 * * *", {});
    await ensureQueue(JOB_REVERIFY_STALE);
    await boss.schedule(JOB_REVERIFY_STALE, "30 3 * * *", {});
  } catch (error) {
    console.warn("[worker] Could not schedule housekeeping:", error);
  }
}

async function main() {
  await writeWorkerHeartbeat();
  setInterval(() => {
    void writeWorkerHeartbeat().catch((err) => {
      console.error("[worker] heartbeat failed", err);
    });
  }, 30_000);

  await initQueue();
  await attachRegisteredHandlers();
  await scheduleHousekeeping();
  await resumeStalledJobs();
  try {
    await resumeStalledProspectExports();
  } catch (error) {
    console.warn(
      "[worker] Could not resume export jobs (run prisma migrate deploy?):",
      error instanceof Error ? error.message : error,
    );
  }
  console.log("[worker] pg-boss handlers attached");
}

let stopping = false;

async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log("[worker] shutting down…");
  requestAnalyzeShutdown();
  requestValidateShutdown();
  requestCommitShutdown();
  requestUndoShutdown();
  await stopQueue();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});