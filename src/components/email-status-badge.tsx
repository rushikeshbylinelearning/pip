import {
  EMAIL_STATUS_LABEL,
  EMAIL_STATUS_TONE,
  STATUS_TONE_CLASSES,
} from "@/components/ui/status";
import { cn } from "@/lib/utils";
import type { ProspectEmailStatus } from "@prisma/client";

export function EmailStatusBadge({
  status,
  className,
}: {
  status: ProspectEmailStatus;
  className?: string;
}) {
  const tone = EMAIL_STATUS_TONE[status];
  const styles = STATUS_TONE_CLASSES[tone];
  const label = EMAIL_STATUS_LABEL[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-caption font-medium",
        styles.bg,
        styles.text,
        className,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", styles.dot)} aria-hidden />
      {label}
    </span>
  );
}