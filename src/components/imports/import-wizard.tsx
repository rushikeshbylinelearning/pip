"use client";

import { ImportCheckStep } from "@/components/imports/import-check-step";
import { ImportDoneStep } from "@/components/imports/import-done-step";
import {
  WIZARD_STEPS,
  stepIndexFromKey,
  stepKeyFromIndex,
  wizardStepFromStatus,
  type ImportDto,
} from "@/components/imports/import-dto";
import { ImportMatchStep } from "@/components/imports/import-match-step";
import { ImportRunStep } from "@/components/imports/import-run-step";
import { ImportUploadStep } from "@/components/imports/import-upload-step";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

export type { ImportDto } from "@/components/imports/import-dto";

export function ImportWizard({ initial }: { initial: ImportDto }) {
  const [imp, setImp] = useState(initial);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const serverStep = wizardStepFromStatus(imp.status);
  const requested = stepIndexFromKey(searchParams.get("step"));
  const activeStep =
    requested != null && requested <= serverStep ? requested : serverStep;

  const pollActive =
    imp.status === "ANALYZING" ||
    imp.status === "VALIDATING" ||
    imp.status === "IMPORTING" ||
    imp.status === "PAUSED" ||
    imp.status === "UPLOADING" ||
    imp.status === "MAPPING";

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/imports/${imp.id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { import: ImportDto };
    setImp(data.import);
  }, [imp.id]);

  useEffect(() => {
    if (!pollActive) return;
    void refresh();
    const ms =
      imp.status === "IMPORTING" ||
      imp.status === "PAUSED" ||
      imp.status === "UPLOADING"
        ? 1000
        : 2000;
    const id = setInterval(refresh, ms);
    return () => clearInterval(id);
  }, [pollActive, refresh, imp.status]);

  const goToStep = useCallback(
    (index: number) => {
      const next = Math.max(0, Math.min(index, 4));
      const params = new URLSearchParams(searchParams.toString());
      params.set("step", stepKeyFromIndex(next));
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  useEffect(() => {
    const current = searchParams.get("step");
    const desired = stepKeyFromIndex(activeStep);
    if (current === desired) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("step", desired);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [activeStep, pathname, router, searchParams]);

  useEffect(() => {
    if (requested != null && requested > serverStep) {
      goToStep(serverStep);
    }
  }, [goToStep, requested, serverStep]);

  const stepProps = useMemo(
    () => ({
      imp,
      onUpdate: setImp,
      onRefresh: refresh,
      onGoToStep: goToStep,
      serverStep,
    }),
    [goToStep, imp, refresh, serverStep],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <WizardStepper
        active={activeStep}
        maxReachable={serverStep}
        onSelect={goToStep}
      />
      <div className="mt-4 flex-1 rounded-lg border border-border bg-card p-4 sm:p-6">
        {activeStep === 0 ? <ImportUploadStep {...stepProps} /> : null}
        {activeStep === 1 ? <ImportMatchStep {...stepProps} /> : null}
        {activeStep === 2 ? <ImportCheckStep {...stepProps} /> : null}
        {activeStep === 3 ? <ImportRunStep {...stepProps} /> : null}
        {activeStep >= 4 ? <ImportDoneStep {...stepProps} /> : null}
      </div>
    </div>
  );
}

function WizardStepper({
  active,
  maxReachable,
  onSelect,
}: {
  active: number;
  maxReachable: number;
  onSelect: (index: number) => void;
}) {
  return (
    <ol className="flex items-center gap-0 text-caption font-medium">
      {WIZARD_STEPS.map((step, idx) => {
        const done = idx < active;
        const current = idx === active;
        const reachable = idx <= maxReachable;
        return (
          <li key={step.key} className="flex flex-1 items-center">
            <button
              type="button"
              disabled={!reachable || current}
              onClick={() => onSelect(idx)}
              className="flex flex-col items-center gap-1 rounded-md px-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-default"
              aria-current={current ? "step" : undefined}
              aria-label={`${step.label}${done ? ", completed" : current ? ", current" : ""}`}
            >
              <span
                className={`flex size-8 items-center justify-center rounded-full border-2 text-xs font-semibold ${
                  done
                    ? "border-primary bg-primary text-primary-foreground"
                    : current
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground"
                }`}
              >
                {done ? "✓" : idx + 1}
              </span>
              <span
                className={
                  current ? "text-foreground" : "text-muted-foreground"
                }
              >
                {step.label}
              </span>
            </button>
            {idx < WIZARD_STEPS.length - 1 ? (
              <span
                className={`mx-2 h-px flex-1 ${idx < active ? "bg-primary" : "bg-border"}`}
                aria-hidden
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export type ImportStepProps = {
  imp: ImportDto;
  onUpdate: (v: ImportDto) => void;
  onRefresh: () => Promise<void>;
  onGoToStep: (index: number) => void;
  serverStep: number;
};
