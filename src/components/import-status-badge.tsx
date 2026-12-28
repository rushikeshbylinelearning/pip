import { cn } from "@/lib/utils";

const TONES: Record<string, string> = {
  COMPLETED: "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  FAILED: "bg-red-500/10 text-red-800 dark:text-red-300",
  IMPORTING: "bg-blue-500/10 text-blue-800 dark:text-blue-300",
  VALIDATING: "bg-blue-500/10 text-blue-800 dark:text-blue-300",
  ANALYZING: "bg-amber-500/10 text-amber-900 dark:text-amber-300",
  UPLOADING: "bg-amber-500/10 text-amber-900 dark:text-amber-300",
  PAUSED: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  CANCELLED: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
};

export function ImportStatusBadge({ status }: { status: string }) {
  const tone = TONES[status] ?? "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300";
  return (
    <span className={cn("inline-flex rounded-md px-2 py-0.5 text-caption font-medium capitalize", tone)}>
      {status.replace(/_/g, " ").toLowerCase()}
    </span>
  );
}