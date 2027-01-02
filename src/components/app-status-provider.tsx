"use client";

import type { ImportLiveProgress } from "@/modules/imports/live-progress";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

export type RunningImportStatus = {
  id: string;
  name: string;
  status: string;
  progressPercent: number;
  currentStage?: string | null;
  liveProgress?: ImportLiveProgress | null;
};

export type ActiveJobStatus = {
  id: string;
  type: string;
  status: string;
  total: number;
  processed: number;
  errors: number;
};

type AppStatusValue = {
  runningImport: RunningImportStatus | null;
  jobs: ActiveJobStatus[];
  workerOffline: boolean;
};

const JOBS_ACTIVE_MS = 3_000;
const JOBS_IDLE_MS = 30_000;
const HEALTH_MS = 60_000;

const AppStatusContext = createContext<AppStatusValue>({
  runningImport: null,
  jobs: [],
  workerOffline: false,
});

export function AppStatusProvider({
  pollImports,
  children,
}: {
  pollImports: boolean;
  children: React.ReactNode;
}) {
  const [runningImport, setRunningImport] = useState<RunningImportStatus | null>(
    null,
  );
  const [jobs, setJobs] = useState<ActiveJobStatus[]>([]);
  const [workerOffline, setWorkerOffline] = useState(false);

  const jobsPending = useRef(false);
  const healthPending = useRef(false);
  const jobsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const healthTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const importRunning = useRef(false);
  const jobsActive = useRef(false);

  useEffect(() => {
    let stopped = false;

    function clearTimers() {
      if (jobsTimer.current) {
        clearTimeout(jobsTimer.current);
        jobsTimer.current = null;
      }
      if (healthTimer.current) {
        clearTimeout(healthTimer.current);
        healthTimer.current = null;
      }
    }

    function jobsDelay() {
      return importRunning.current || jobsActive.current
        ? JOBS_ACTIVE_MS
        : JOBS_IDLE_MS;
    }

    function scheduleJobs(delay: number) {
      if (stopped || document.hidden) return;
      if (jobsTimer.current) clearTimeout(jobsTimer.current);
      jobsTimer.current = setTimeout(() => {
        void pollJobs();
      }, delay);
    }

    function scheduleHealth(delay: number) {
      if (stopped || document.hidden) return;
      if (healthTimer.current) clearTimeout(healthTimer.current);
      healthTimer.current = setTimeout(() => {
        void pollHealth();
      }, delay);
    }

    async function pollJobs() {
      if (stopped || document.hidden || jobsPending.current) return;
      jobsPending.current = true;
      try {
        const tasks: Promise<void>[] = [
          fetch("/api/background-jobs/active")
            .then(async (res) => {
              if (!res.ok) return;
              const data = (await res.json()) as { jobs?: ActiveJobStatus[] };
              const next = data.jobs ?? [];
              jobsActive.current = next.length > 0;
              if (!stopped) setJobs(next);
            })
            .catch(() => {
              // ignore
            }),
        ];
        if (pollImports) {
          tasks.push(
            fetch("/api/imports/running")
              .then(async (res) => {
                if (!res.ok) return;
                const data = (await res.json()) as {
                  import: RunningImportStatus | null;
                };
                importRunning.current = Boolean(data.import);
                if (!stopped) setRunningImport(data.import);
              })
              .catch(() => {
                // ignore
              }),
          );
        }
        await Promise.all(tasks);
      } finally {
        jobsPending.current = false;
        scheduleJobs(jobsDelay());
      }
    }

    async function pollHealth() {
      if (stopped || document.hidden || healthPending.current) return;
      healthPending.current = true;
      try {
        const res = await fetch("/api/health");
        const data = (await res.json()) as { worker?: boolean };
        if (!stopped) setWorkerOffline(!data.worker);
      } catch {
        if (!stopped) setWorkerOffline(true);
      } finally {
        healthPending.current = false;
        scheduleHealth(HEALTH_MS);
      }
    }

    function onVisibility() {
      if (document.hidden) {
        clearTimers();
        return;
      }
      void pollJobs();
      void pollHealth();
    }

    document.addEventListener("visibilitychange", onVisibility);
    if (!document.hidden) {
      void pollJobs();
      void pollHealth();
    }

    return () => {
      stopped = true;
      clearTimers();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pollImports]);

  const value = useMemo(
    () => ({ runningImport, jobs, workerOffline }),
    [runningImport, jobs, workerOffline],
  );

  return (
    <AppStatusContext.Provider value={value}>{children}</AppStatusContext.Provider>
  );
}

export function useAppStatus() {
  return useContext(AppStatusContext);
}
