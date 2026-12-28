import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; onClick?: () => void; href?: string };
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-6 py-12 text-center",
        className,
      )}
    >
      <div className="mb-4 rounded-full bg-muted p-3 text-muted-foreground">
        <Icon className="size-6" aria-hidden />
      </div>
      <h3 className="text-section-title">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-sm text-table text-muted-foreground">{description}</p>
      ) : null}
      {action ? (
        <EmptyStateAction
          label={action.label}
          href={action.href}
          onClick={action.onClick}
          className="mt-4"
        />
      ) : null}
    </div>
  );
}

function EmptyStateAction({
  label,
  href,
  onClick,
  className,
}: {
  label: string;
  href?: string;
  onClick?: () => void;
  className?: string;
}) {
  if (href) {
    return (
      <Button asChild className={className}>
        <Link href={href}>{label}</Link>
      </Button>
    );
  }
  return (
    <Button type="button" onClick={onClick} className={className}>
      {label}
    </Button>
  );
}