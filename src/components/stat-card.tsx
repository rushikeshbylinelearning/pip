import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

export function StatCard({
  label,
  value,
  subText,
  delta,
  icon: Icon,
  loading,
  className,
}: {
  label: string;
  value?: string | number;
  subText?: string;
  delta?: { value: string; positive?: boolean };
  icon?: LucideIcon;
  loading?: boolean;
  className?: string;
}) {
  return (
    <Card className={cn("shadow-none", className)}>
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0 space-y-1">
          <p className="text-caption font-medium">{label}</p>
          {loading ? (
            <Skeleton className="h-7 w-20" />
          ) : (
            <p className="font-tabular text-xl font-semibold tracking-tight">{value}</p>
          )}
          {!loading && (subText || delta) ? (
            <p className="text-caption">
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
          ) : null}
        </div>
        {Icon ? (
          <div className="rounded-lg bg-muted p-2 text-muted-foreground">
            <Icon className="size-4" aria-hidden />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}