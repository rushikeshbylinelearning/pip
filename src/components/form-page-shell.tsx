import { cn } from "@/lib/utils";

/** Constrained width for forms and settings (grids use full width). */
export function FormPageShell({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("mx-auto w-full max-w-[1200px]", className)}>{children}</div>;
}