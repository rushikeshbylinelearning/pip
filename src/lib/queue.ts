import { PgBoss, type Job } from "pg-boss";

export const JOB_ANALYZE_IMPORT = "analyze-import";
export const JOB_ANALYZE_IMPORT_FILE = "analyze-import-file";
export const JOB_EXTRACT_ZIP = "extract-import-zip";
export const JOB_UNDO_IMPORT_FILE = "undo-import-file";
export const JOB_VALIDATE_IMPORT = "validate-import";
export const JOB_COMMIT_IMPORT = "commit-import";
export const JOB_UNDO_IMPORT = "undo-import";
export const JOB_IMPORT_HOUSEKEEPING = "import-housekeeping";
export const JOB_LEARN_PATTERNS = "learn-patterns";
export const JOB_LEARN_PATTERNS_ORG = "learn-patterns-org";
export const JOB_LEARN_PATTERNS_ALL = "learn-patterns-all";
export const JOB_GENERATE_CANDIDATES = "generate-candidates";
export const JOB_VERIFY_EMAILS = "verify-emails";
export const JOB_DEDUP_SCAN = "dedup-scan";
export const JOB_BACKFILL_IDENTIFIERS = "backfill-identifiers";
export const JOB_PROSPECT_EXPORT = "prospect-export";
export const JOB_CHECK_ORG_DOMAINS = "check-org-domains";
export const JOB_ORG_DEDUP_SCAN = "org-dedup-scan";
export const JOB_RELEARN_CHANGED_ORGS = "relearn-changed-orgs";
export const JOB_REVERIFY_STALE = "reverify-stale";
export const JOB_ENRICH_PROSPECTS = "enrich-prospects";
export const JOB_EVALUATE_ENGINE = "evaluate-engine";

type JobHandler<T> = (payload: T) => Promise<void>;

let boss: PgBoss | null = null;
const handlers = new Map<string, JobHandler<unknown>>();

export async function initQueue(): Promise<PgBoss> {
  if (boss) {
    return boss;
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for pg-boss");
  }
  boss = new PgBoss({ connectionString });
  boss.on("error", (error: Error) => {
    console.error("[pg-boss]", error);
  });
  await boss.start();
  return boss;
}

export async function getQueue(): Promise<PgBoss> {
  return initQueue();
}

/** pg-boss requires a queue row before send/schedule/work. */
export async function ensureQueue(jobName: string): Promise<void> {
  const instance = await getQueue();
  try {
    await instance.createQueue(jobName);
  } catch {
    // queue may already exist
  }
}

export function registerHandler<T>(
  jobName: string,
  handler: JobHandler<T>,
): void {
  handlers.set(jobName, handler as JobHandler<unknown>);
}

export async function attachRegisteredHandlers(): Promise<void> {
  const instance = await getQueue();
  for (const jobName of handlers.keys()) {
    await ensureQueue(jobName);
  }
  for (const [jobName, handler] of handlers) {
    await instance.work(jobName, async (jobs: Job[]) => {
      for (const job of jobs) {
        if (job?.data) {
          await handler(job.data);
        }
      }
    });
  }
}

export async function enqueue<T extends object>(
  jobName: string,
  payload: T,
  options?: { singletonKey?: string },
): Promise<string | null> {
  const instance = await getQueue();
  await ensureQueue(jobName);
  return instance.send(jobName, payload, {
    retryLimit: 3,
    retryDelay: 30,
    singletonKey: options?.singletonKey,
  });
}

export async function stopQueue(): Promise<void> {
  if (!boss) return;
  await boss.stop({ graceful: true, timeout: 30_000 });
  boss = null;
}