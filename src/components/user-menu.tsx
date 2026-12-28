"use client";

import { Avatar } from "@/components/avatar";
import { ThemeProviderContextSwitch } from "@/components/user-menu-theme";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import type { SessionUser } from "@/lib/auth";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function UserMenu({ user, compact }: { user: SessionUser; compact?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function onLogout() {
    setLoading(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className={
            compact
              ? "size-9 p-0"
              : "h-auto w-full justify-start gap-2 px-2 py-2"
          }
          aria-label="Account menu"
        >
          <Avatar name={user.name} size="sm" />
          {!compact ? (
            <span className="min-w-0 flex-1 truncate text-left">
              <span className="block truncate text-table font-medium">{user.name}</span>
              <span className="block truncate text-caption capitalize">
                {user.role.toLowerCase()}
              </span>
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="text-table font-medium">{user.name}</p>
          <p className="text-caption">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <ThemeProviderContextSwitch />
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={loading} onClick={() => void onLogout()}>
          <LogOut className="size-4" />
          {loading ? "Signing out…" : "Log out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}