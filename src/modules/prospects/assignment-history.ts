import { prisma } from "@/lib/db";

export type AssignmentTimelineEntry = {
  id: string;
  assignedToId: string | null;
  assignedToName: string | null;
  assignedByName: string;
  reason: string;
  startedAt: string;
  endedAt: string | null;
  summary: string;
};

function daysBetween(start: Date, end: Date): number {
  return Math.max(
    1,
    Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
  );
}

function formatShort(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export async function listProspectAssignmentTimeline(
  prospectId: string,
): Promise<AssignmentTimelineEntry[]> {
  const rows = await prisma.prospectAssignment.findMany({
    where: { prospectId },
    orderBy: { startedAt: "desc" },
    include: {
      assignedTo: { select: { name: true } },
      assignedBy: { select: { name: true } },
    },
  });

  return rows.map((r) => {
    const end = r.endedAt ?? new Date();
    const duration =
      r.endedAt == null
        ? "current"
        : `${daysBetween(r.startedAt, r.endedAt)} days`;
    const assignee = r.assignedTo?.name ?? "Unassigned";
    const range = r.endedAt
      ? `${formatShort(r.startedAt)} → ${formatShort(r.endedAt)} (${duration})`
      : `since ${formatShort(r.startedAt)}`;
    return {
      id: r.id,
      assignedToId: r.assignedToId,
      assignedToName: r.assignedTo?.name ?? null,
      assignedByName: r.assignedBy.name,
      reason: r.reason,
      startedAt: r.startedAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
      summary: `Assigned to ${assignee} by ${r.assignedBy.name} · ${range}`,
    };
  });
}