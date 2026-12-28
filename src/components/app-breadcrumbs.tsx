"use client";

import { cn } from "@/lib/utils";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  prospects: "Prospects",
  organizations: "Organizations",
  "email-intelligence": "Email Intelligence",
  campaigns: "Campaigns",
  imports: "Imports",
  import: "Import",
  admin: "Admin",
  users: "Users",
  settings: "Settings",
  new: "New",
};

export function AppBreadcrumbs({ className }: { className?: string }) {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);

  if (!segments.length) {
    return (
      <nav aria-label="Breadcrumb" className={cn("flex items-center text-table", className)}>
        <span className="font-medium text-foreground">Dashboard</span>
      </nav>
    );
  }

  const crumbs = segments.map((seg, i) => {
    const href = "/" + segments.slice(0, i + 1).join("/");
    const label = SEGMENT_LABELS[seg] ?? seg.replace(/-/g, " ");
    const isLast = i === segments.length - 1;
    const isUuid = /^[0-9a-f-]{36}$/i.test(seg);
    return {
      href: isLast || isUuid ? undefined : href,
      label: isUuid ? "Detail" : label,
    };
  });

  return (
    <nav aria-label="Breadcrumb" className={cn("flex flex-wrap items-center gap-1 text-table", className)}>
      {crumbs.map((c, i) => (
        <span key={`${c.label}-${i}`} className="inline-flex items-center gap-1">
          {i > 0 ? <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden /> : null}
          {c.href ? (
            <Link href={c.href} className="text-muted-foreground hover:text-foreground">
              {c.label}
            </Link>
          ) : (
            <span className="font-medium capitalize text-foreground">{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}