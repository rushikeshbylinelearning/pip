import type { ProspectEmailStatus, ProspectStatus } from "@prisma/client";

export type StatusTone = "emerald" | "blue" | "zinc" | "amber" | "red" | "violet";

export const EMAIL_STATUS_TONE: Record<ProspectEmailStatus, StatusTone> = {
  VALID: "emerald",
  CONFIRMED: "emerald",
  LIKELY: "blue",
  UNVERIFIED: "zinc",
  ACCEPT_ALL: "amber",
  UNKNOWN: "amber",
  WEBMAIL: "zinc",
  ROLE: "zinc",
  DISPOSABLE: "zinc",
  INVALID: "red",
  BOUNCED: "red",
};

export const PROSPECT_STATUS_TONE: Record<ProspectStatus, StatusTone> = {
  NEW: "zinc",
  IN_PROGRESS: "blue",
  CONTACTED: "violet",
  REPLIED: "emerald",
  NOT_INTERESTED: "amber",
  DO_NOT_CONTACT: "red",
};

export const EMAIL_STATUS_LABEL: Record<ProspectEmailStatus, string> = {
  VALID: "Valid",
  CONFIRMED: "Confirmed",
  LIKELY: "Likely",
  UNVERIFIED: "Unverified",
  ACCEPT_ALL: "Accept-all",
  UNKNOWN: "Unknown",
  WEBMAIL: "Webmail",
  ROLE: "Role",
  DISPOSABLE: "Disposable",
  INVALID: "Invalid",
  BOUNCED: "Bounced",
};

export const PROVENANCE_LABEL: Record<string, string> = {
  IMPORTED: "Imported",
  PATTERN_INFERRED: "Pattern",
  PROVIDER_FOUND: "Provider",
  MANUAL: "Manual",
  CONFIRMED: "Confirmed",
};

export const PROSPECT_STATUS_LABEL: Record<ProspectStatus, string> = {
  NEW: "New",
  IN_PROGRESS: "In progress",
  CONTACTED: "Contacted",
  REPLIED: "Replied",
  NOT_INTERESTED: "Not interested",
  DO_NOT_CONTACT: "Do not contact",
};

export const STATUS_TONE_CLASSES: Record<
  StatusTone,
  { bg: string; text: string; dot: string }
> = {
  emerald: {
    bg: "bg-emerald-500/10 dark:bg-emerald-500/15",
    text: "text-emerald-800 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  blue: {
    bg: "bg-blue-500/10 dark:bg-blue-500/15",
    text: "text-blue-800 dark:text-blue-300",
    dot: "bg-blue-500",
  },
  zinc: {
    bg: "bg-zinc-500/10 dark:bg-zinc-400/10",
    text: "text-zinc-700 dark:text-zinc-300",
    dot: "bg-zinc-400 dark:bg-zinc-500",
  },
  amber: {
    bg: "bg-amber-500/10 dark:bg-amber-500/15",
    text: "text-amber-900 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  red: {
    bg: "bg-red-500/10 dark:bg-red-500/15",
    text: "text-red-800 dark:text-red-300",
    dot: "bg-red-500",
  },
  violet: {
    bg: "bg-violet-500/10 dark:bg-violet-500/15",
    text: "text-violet-800 dark:text-violet-300",
    dot: "bg-violet-500",
  },
};
