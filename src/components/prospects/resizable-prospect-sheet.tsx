"use client";

import { Sheet, SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useCallback, useEffect, useRef, useState } from "react";

const WIDTH_KEY = "pip-prospect-drawer-width";
const DEFAULT_W = 520;
const MIN_W = 420;
const MAX_W = 720;

function loadWidth(): number {
  try {
    const v = Number(localStorage.getItem(WIDTH_KEY));
    if (v >= MIN_W && v <= MAX_W) return v;
  } catch {
    // ignore
  }
  return DEFAULT_W;
}

export function ResizableProspectSheet({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const [width, setWidth] = useState(DEFAULT_W);
  const dragging = useRef(false);
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    setWidth(loadWidth());
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    dragging.current = true;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragging.current) return;
    const next = Math.min(MAX_W, Math.max(MIN_W, window.innerWidth - e.clientX));
    setWidth(next);
  }, []);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    try {
      localStorage.setItem(WIDTH_KEY, String(widthRef.current));
    } catch {
      // ignore
    }
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
  }, []);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={cn("flex w-full flex-col gap-0 p-0 sm:max-w-none")}
        style={{ width, maxWidth: "100vw" }}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize drawer"
          className="absolute left-0 top-0 z-10 h-full w-1.5 cursor-col-resize hover:bg-primary/20"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        />
        {children}
      </SheetContent>
    </Sheet>
  );
}