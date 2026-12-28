const FIELD_LABELS: Record<string, string> = {
  firstName: "First name",
  lastName: "Last name",
  title: "Title",
  location: "Location",
  notes: "Notes",
  status: "Status",
  organizationId: "Organization",
  assignedToId: "Assigned to",
  email: "Email",
  linkedinUrl: "LinkedIn",
  fullName: "Full name",
};

export type HistoryEntry = {
  id: string;
  at: string;
  userName: string;
  summary: string;
};

export function formatAuditEntry(input: {
  id: string;
  createdAt: Date;
  action: string;
  oldValues: unknown;
  newValues: unknown;
  userName: string;
}): HistoryEntry {
  const oldV = (input.oldValues ?? {}) as Record<string, unknown>;
  const newV = (input.newValues ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(oldV), ...Object.keys(newV)])].filter(
    (k) => k !== "version",
  );

  const parts: string[] = [];
  for (const key of keys) {
    const label = FIELD_LABELS[key] ?? key;
    const from = formatVal(oldV[key]);
    const to = formatVal(newV[key]);
    if (from === to) continue;
    parts.push(`${label} from ${from} to ${to}`);
  }

  let summary: string;
  if (parts.length) {
    summary = `${input.userName} changed ${parts.join("; ")}`;
  } else {
    summary = `${input.userName} — ${input.action.replace(/_/g, " ").toLowerCase()}`;
  }

  return {
    id: input.id,
    at: input.createdAt.toISOString(),
    userName: input.userName,
    summary,
  };
}

function formatVal(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}