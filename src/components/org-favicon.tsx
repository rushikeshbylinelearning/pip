"use client";

import { useState } from "react";

export function OrgFavicon({
  domain,
  name,
  size = 16,
  className,
}: {
  domain?: string | null;
  name: string;
  size?: number;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const boxClass =
    className ??
    "inline-flex shrink-0 items-center justify-center rounded-sm bg-muted font-bold text-muted-foreground";

  if (!domain || broken) {
    return (
      <span className={boxClass} style={{ width: size, height: size, fontSize: Math.max(9, size * 0.55) }} aria-hidden>
        {initial}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=${size * 2}`}
      alt=""
      width={size}
      height={size}
      className={className ?? "size-4 shrink-0 rounded-sm"}
      onError={() => setBroken(true)}
    />
  );
}