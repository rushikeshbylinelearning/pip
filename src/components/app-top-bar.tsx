"use client";

import { AppBreadcrumbs } from "@/components/app-breadcrumbs";
import { BackgroundJobIndicator } from "@/components/background-job-indicator";
import { CommandPalette } from "@/components/command-palette";
import { ImportJobIndicator } from "@/components/import-job-indicator";
import { Kbd } from "@/components/kbd";
import { Button } from "@/components/ui/button";
import type { SessionUser } from "@/lib/auth";
import { Search } from "lucide-react";
import { useState } from "react";

export function AppTopBar({
  user,
  showImportIndicator,
}: {
  user: SessionUser;
  showImportIndicator?: boolean;
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-background px-6">
        <AppBreadcrumbs className="min-w-0 flex-1" />
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="hidden h-8 gap-2 text-muted-foreground sm:inline-flex"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open command palette"
          >
            <Search className="size-3.5" />
            <span className="text-table">Search</span>
            <span className="ml-1 flex items-center gap-0.5">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8 sm:hidden"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open search"
          >
            <Search className="size-4" />
          </Button>
          {showImportIndicator ? <ImportJobIndicator /> : null}
          <BackgroundJobIndicator />
        </div>
      </header>
      <CommandPalette user={user} open={paletteOpen} onOpenChange={setPaletteOpen} />
    </>
  );
}