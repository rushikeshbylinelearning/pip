"use client";

import { useSidebarCollapsed } from "@/hooks/use-sidebar-collapsed";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/lib/auth";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ChevronLeft,
  LayoutDashboard,
  Mail,
  Megaphone,
  PanelLeft,
  Settings,
  Upload,
  UserCircle2,
  Users,
  Copy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UserMenu } from "@/components/user-menu";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
};

const WORKSPACE: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/prospects", label: "Prospects", icon: Users },
  { href: "/organizations", label: "Organizations", icon: Building2 },
  { href: "/email-intelligence", label: "Email Intelligence", icon: Mail },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
];

function isActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/" || pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({
  item,
  collapsed,
  active,
}: {
  item: NavItem;
  collapsed: boolean;
  active: boolean;
}) {
  const link = (
    <Link
      href={item.href}
      className={cn(
        "flex items-center gap-3 rounded-lg px-2.5 py-2 text-table font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-primary/10 text-primary"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
        collapsed && "justify-center px-2",
      )}
    >
      <item.icon className="size-4 shrink-0" aria-hidden />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
    </Link>
  );

  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right">{item.label}</TooltipContent>
      </Tooltip>
    );
  }
  return link;
}

export function AppSidebar({ user }: { user: SessionUser }) {
  const pathname = usePathname();
  const { collapsed, setCollapsed, hydrated } = useSidebarCollapsed();
  const permissions = user.permissions ?? [];
  const canImports = Boolean(user.isAdmin || permissions.includes("imports.view"));
  const canDuplicates = Boolean(
    user.isAdmin || permissions.includes("duplicates.view"),
  );
  const canUsers = Boolean(user.isAdmin || permissions.includes("users.manage"));
  const canSettings = Boolean(
    user.isAdmin ||
      permissions.includes("settings.manage") ||
      permissions.includes("users.manage") ||
      permissions.includes("permissions.manage"),
  );

  const width = collapsed ? "w-14" : "w-60";

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200",
        hydrated ? width : "w-60",
      )}
    >
      <div
        className={cn(
          "flex h-14 items-center border-b border-border px-3",
          collapsed ? "justify-center" : "justify-between",
        )}
      >
        <Link href="/dashboard" className="flex items-center gap-2 overflow-hidden">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
            P
          </span>
          {!collapsed ? (
            <span className="truncate text-table font-semibold tracking-tight">PIP</span>
          ) : null}
        </Link>
        {!collapsed ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse sidebar"
          >
            <ChevronLeft className="size-4" />
          </Button>
        ) : null}
      </div>

      <nav className="flex flex-1 flex-col gap-6 overflow-y-auto p-2">
        <NavGroup
          title="Workspace"
          collapsed={collapsed}
          items={WORKSPACE}
          pathname={pathname}
        />
        {canImports || canDuplicates ? (
          <NavGroup
            title="Data"
            collapsed={collapsed}
            items={[
              ...(canImports
                ? [{ href: "/imports", label: "Imports", icon: Upload }]
                : []),
              ...(canDuplicates
                ? [{ href: "/duplicates", label: "Duplicates", icon: Copy }]
                : []),
            ]}
            pathname={pathname}
          />
        ) : null}
        {canUsers || canSettings ? (
          <NavGroup
            title="Admin"
            collapsed={collapsed}
            items={[
              ...(canUsers
                ? [{ href: "/admin/users", label: "Users & access", icon: UserCircle2 }]
                : []),
              ...(canSettings
                ? [{ href: "/admin/settings", label: "Settings", icon: Settings }]
                : []),
            ]}
            pathname={pathname}
          />
        ) : null}
      </nav>

      <div className="border-t border-border p-2">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
            >
              <PanelLeft className="size-4" />
            </Button>
            <UserMenu user={user} compact />
          </div>
        ) : (
          <UserMenu user={user} />
        )}
      </div>
    </aside>
  );
}

function NavGroup({
  title,
  collapsed,
  items,
  pathname,
}: {
  title: string;
  collapsed: boolean;
  items: NavItem[];
  pathname: string;
}) {
  return (
    <div className="space-y-1">
      {!collapsed ? (
        <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </p>
      ) : null}
      <div className="flex flex-col gap-0.5">
        {items.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            collapsed={collapsed}
            active={isActive(pathname, item.href)}
          />
        ))}
      </div>
    </div>
  );
}