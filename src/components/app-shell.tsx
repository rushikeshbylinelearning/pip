"use client";

import { AppSidebar } from "@/components/app-sidebar";
import { AppTopBar } from "@/components/app-top-bar";
import { DesktopNotice } from "@/components/desktop-notice";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { WorkerOfflineBanner } from "@/components/worker-offline-banner";
import { ImportPageDropOverlay } from "@/components/imports/import-page-drop-overlay";
import type { SessionUser } from "@/lib/auth";

type AppShellProps = {
  user: SessionUser;
  children: React.ReactNode;
};

export function AppShell({ user, children }: AppShellProps) {
  const showImportIndicator = user.role === "ADMIN";

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <KeyboardShortcuts />
      <AppSidebar user={user} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <AppTopBar user={user} showImportIndicator={showImportIndicator} />
        <DesktopNotice />
        <WorkerOfflineBanner />
        <main className="flex min-h-0 flex-1 flex-col overflow-auto p-6">{children}</main>
      </div>
      <ImportPageDropOverlay enabled={showImportIndicator} />
    </div>
  );
}