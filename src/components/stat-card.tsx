import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";

export function StatCard({
  label,
  value,
  subText,
  delta,
  icon: Icon,
  loading,
  href,
  className,
}: {
  label: string;
  value?: string | number;
  subText?: string;
  delta?: { value: string; positive?: boolean };
  icon?: LucideIcon;
  loading?: boolean;
  href?: string;
  className?: string;
}) {
  const card = (
    <Card
      className={cn(
        "h-full shadow-none",
        href && "transition-colors hover:border-foreground/15 hover:bg-muted/30",
        className,
      )}
    >
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0 space-y-1">
          <p className="text-caption font-medium">{label}</p>
          {loading ? (
            <Skeleton className="h-7 w-20" />
          ) : (
            <p className="font-tabular text-xl font-semibold tracking-tight">{value}</p>
          )}
          {!loading && (subText || delta) ? (
            <p className="truncate text-caption">
              {delta ? (
                <span
                  className={cn(
                    "font-medium",
                    delta.positive === true && "text-emerald-600 dark:text-emerald-400",
                    delta.positive === false && "text-red-600 dark:text-red-400",
                  )}
                >
                  {delta.value}
                </span>
              ) : null}
              {delta && subText ? " · " : null}
              {subText}
            </p>
          ) : loading ? (
            <Skeleton className="h-3 w-24" />
          ) : (
            <p className="h-[1.4em] text-caption" aria-hidden>
              &nbsp;
            </p>
          )}
        </div>
        {Icon ? (
          <div className="rounded-lg bg-muted p-2 text-muted-foreground">
            <Icon className="size-4" aria-hidden />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );

  if (!href || loading) return card;

  return (
    <Link
      href={href}
      className="block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {card}
    </Link>
  );
}
