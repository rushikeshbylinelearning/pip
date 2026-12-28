import { prisma } from "@/lib/db";
import { normalizeEmail } from "@/lib/normalize";
import { recordVerification } from "@/modules/intelligence/verification-policy";
import { learnPatternsForOrgDebounced } from "@/modules/intelligence/learn-debounce";
import type { SessionUser } from "@/lib/auth";
import type { ProspectEmailStatus } from "@prisma/client";

export type BounceEventKind =
  | "hard_bounce"
  | "soft_bounce"
  | "delivered"
  | "opened"
  | "replied"
  | "unsubscribe"
  | "complaint"
  | "unknown";

const HEADER_ALIASES: Record<string, "email" | "event" | "date" | "reason"> = {
  email: "email",
  "email address": "email",
  address: "email",
  recipient: "email",
  "recipient email": "email",
  event: "event",
  status: "event",
  type: "event",
  bounce_type: "event",
  "bounce type": "event",
  action: "event",
  date: "date",
  timestamp: "date",
  time: "date",
  occurred: "date",
  occurred_at: "date",
  reason: "reason",
  diagnostic: "reason",
  "error": "reason",
  description: "reason",
  detail: "reason",
};

const EVENT_MAP: Array<{ test: RegExp; kind: BounceEventKind }> = [
  { test: /hard\s*bounce|permanent|undeliverable|failed|invalid/i, kind: "hard_bounce" },
  { test: /soft\s*bounce|transient|deferred|mailbox.?full/i, kind: "soft_bounce" },
  { test: /unsub/i, kind: "unsubscribe" },
  { test: /complaint|spam/i, kind: "complaint" },
  { test: /replied|reply/i, kind: "replied" },
  { test: /open/i, kind: "opened" },
  { test: /deliver/i, kind: "delivered" },
  { test: /bounce/i, kind: "hard_bounce" },
];

export function detectBounceColumns(
  headers: string[],
): Partial<Record<"email" | "event" | "date" | "reason", number>> {
  const out: Partial<Record<"email" | "event" | "date" | "reason", number>> = {};
  headers.forEach((h, i) => {
    const key = HEADER_ALIASES[h.trim().toLowerCase()];
    if (key && out[key] == null) out[key] = i;
  });
  if (out.email == null) {
    const idx = headers.findIndex((h) => /email|mail/i.test(h));
    if (idx >= 0) out.email = idx;
  }
  return out;
}

export function classifyBounceEvent(raw: string): BounceEventKind {
  const v = raw.trim();
  if (!v) return "unknown";
  for (const { test, kind } of EVENT_MAP) {
    if (test.test(v)) return kind;
  }
  return "unknown";
}

export type BounceImportRow = {
  email: string;
  event: BounceEventKind;
  date?: string;
  reason?: string;
};

export type BounceImportSummary = {
  matched: number;
  unmatched: number;
  bounces: number;
  confirmed: number;
  unsubscribes: number;
  softBounces: number;
};

export function parseBounceCsv(
  text: string,
): { headers: string[]; columns: ReturnType<typeof detectBounceColumns>; rows: BounceImportRow[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) {
    return { headers: [], columns: {}, rows: [] };
  }
  const headers = splitCsvLine(lines[0]!);
  const columns = detectBounceColumns(headers);
  const emailIdx = columns.email;
  const eventIdx = columns.event;
  const dateIdx = columns.date;
  const reasonIdx = columns.reason;
  const rows: BounceImportRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const email = emailIdx != null ? cells[emailIdx]?.trim() ?? "" : "";
    if (!email) continue;
    const eventRaw = eventIdx != null ? cells[eventIdx] ?? "" : "";
    rows.push({
      email,
      event: classifyBounceEvent(eventRaw),
      date: dateIdx != null ? cells[dateIdx] : undefined,
      reason: reasonIdx != null ? cells[reasonIdx] : undefined,
    });
  }
  return { headers, columns, rows };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function resultForEvent(
  kind: BounceEventKind,
): { status: ProspectEmailStatus | null; doNotContact: boolean } {
  switch (kind) {
    case "hard_bounce":
      return { status: "BOUNCED", doNotContact: false };
    case "delivered":
    case "opened":
    case "replied":
      return { status: "CONFIRMED", doNotContact: false };
    case "unsubscribe":
    case "complaint":
      return { status: null, doNotContact: true };
    case "soft_bounce":
    case "unknown":
    default:
      return { status: null, doNotContact: false };
  }
}

export async function applyBounceImport(
  session: SessionUser,
  rows: BounceImportRow[],
): Promise<BounceImportSummary> {
  const summary: BounceImportSummary = {
    matched: 0,
    unmatched: 0,
    bounces: 0,
    confirmed: 0,
    unsubscribes: 0,
    softBounces: 0,
  };
  const orgIds = new Set<string>();

  for (const row of rows) {
    const normalized = normalizeEmail(row.email);
    const pe = await prisma.prospectEmail.findFirst({
      where: { normalizedEmail: normalized, prospect: { deletedAt: null } },
      include: { prospect: { select: { id: true, organizationId: true } } },
    });
    if (!pe) {
      summary.unmatched += 1;
      continue;
    }
    summary.matched += 1;
    const mapped = resultForEvent(row.event);
    if (row.event === "soft_bounce") summary.softBounces += 1;
    if (row.event === "hard_bounce") summary.bounces += 1;
    if (mapped.status === "CONFIRMED") summary.confirmed += 1;
    if (mapped.doNotContact) summary.unsubscribes += 1;

    const isSoft = row.event === "soft_bounce" || mapped.status == null;
    await recordVerification({
      prospectEmailId: pe.id,
      email: pe.email,
      stage: isSoft ? "LOCAL" : "PROVIDER",
      provider: "delivery-feedback",
      result: mapped.status ?? pe.status,
      subChecks: {},
      costCredits: 0,
      requestedById: session.id,
      rawResponse: {
        event: row.event,
        date: row.date ?? null,
        reason: row.reason ?? null,
      },
    });

    if (mapped.status === "CONFIRMED") {
      await prisma.prospectEmail.update({
        where: { id: pe.id },
        data: { provenance: "CONFIRMED", source: "CONFIRMED", verifiedAt: new Date() },
      });
    }

    if (mapped.doNotContact) {
      await prisma.prospect.update({
        where: { id: pe.prospect.id },
        data: { status: "DO_NOT_CONTACT" },
      });
    }

    if (pe.prospect.organizationId && (mapped.status === "BOUNCED" || mapped.status === "CONFIRMED")) {
      orgIds.add(pe.prospect.organizationId);
    }
  }

  for (const orgId of orgIds) {
    await learnPatternsForOrgDebounced(orgId, mappedTrigger(orgId));
  }

  return summary;
}

function mappedTrigger(_orgId: string): "CONFIRM" | "IMPORT" {
  return "IMPORT";
}
