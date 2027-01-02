import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { normalizeEmail } from "@/lib/normalize";
import { learnPatternsForOrgDebounced } from "@/modules/intelligence/learn-debounce";
import { plausibilityToEmailStatus } from "@/modules/intelligence/candidates";
import { prospectIsVisible } from "@/modules/prospects/service";
import type { ProspectEmailProvenance } from "@prisma/client";

async function candidateProspectVisible(
  session: SessionUser | undefined,
  prospectId: string,
): Promise<boolean> {
  if (!session) return true;
  return prospectIsVisible(session, prospectId);
}

export async function rejectCandidate(
  candidateId: string,
  session?: SessionUser,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await prisma.emailCandidate.findUnique({
    where: { id: candidateId },
    include: { pattern: true, prospect: { select: { organizationId: true } } },
  });
  if (!row) return { ok: false, error: "NOT_FOUND" };
  if (!(await candidateProspectVisible(session, row.prospectId))) {
    return { ok: false, error: "NOT_FOUND" };
  }
  if (row.status === "PROMOTED") return { ok: false, error: "ALREADY_PROMOTED" };

  await prisma.emailCandidate.update({
    where: { id: row.id },
    data: { status: "REJECTED" },
  });

  if (row.patternId && row.prospect.organizationId) {
    await prisma.patternEvidence.create({
      data: {
        patternId: row.patternId,
        prospectId: row.prospectId,
        prospectEmailId: null,
        localPart: row.normalizedEmail.split("@")[0] ?? "",
        weight: 0.25,
        observedAt: new Date(),
        source: "IMPORTED",
        isNegative: true,
      },
    });
    await learnPatternsForOrgDebounced(row.prospect.organizationId, "MANUAL");
  }
  return { ok: true };
}

export async function selectCandidate(candidateId: string, session?: SessionUser) {
  const row = await prisma.emailCandidate.findUnique({ where: { id: candidateId } });
  if (!row) return { ok: false as const, error: "NOT_FOUND" };
  if (!(await candidateProspectVisible(session, row.prospectId))) {
    return { ok: false as const, error: "NOT_FOUND" };
  }
  await prisma.emailCandidate.updateMany({
    where: { prospectId: row.prospectId, status: "SELECTED" },
    data: { status: "PROPOSED" },
  });
  await prisma.emailCandidate.update({
    where: { id: row.id },
    data: { status: "SELECTED" },
  });
  return { ok: true as const };
}

export async function promoteCandidateByEmail(input: {
  prospectId: string;
  email: string;
  pattern: string;
  score: number;
  candidateId?: string;
  provenance?: ProspectEmailProvenance;
}): Promise<{ ok: true; emailId: string } | { ok: false; error: string }> {
  const normalized = normalizeEmail(input.email);
  const existing = await prisma.prospectEmail.findFirst({
    where: { prospectId: input.prospectId, normalizedEmail: normalized },
  });
  if (existing) {
    if (input.candidateId) {
      await prisma.emailCandidate.update({
        where: { id: input.candidateId },
        data: { status: "PROMOTED", promotedEmailId: existing.id },
      });
    }
    return { ok: true, emailId: existing.id };
  }

  const taken = await prisma.prospectEmail.findFirst({
    where: {
      normalizedEmail: normalized,
      prospectId: { not: input.prospectId },
      prospect: { deletedAt: null },
    },
  });
  if (taken) return { ok: false, error: "Email already in use" };

  const existingCount = await prisma.prospectEmail.count({
    where: { prospectId: input.prospectId },
  });
  const status = plausibilityToEmailStatus(input.score);
  const row = await prisma.prospectEmail.create({
    data: {
      prospectId: input.prospectId,
      email: input.email,
      normalizedEmail: normalized,
      status,
      source: "GENERATED",
      provenance: input.provenance ?? "PATTERN_INFERRED",
      pattern: input.pattern,
      score: input.score,
      isPrimary: existingCount === 0,
    },
  });

  const candidate =
    input.candidateId
      ? await prisma.emailCandidate.findUnique({ where: { id: input.candidateId } })
      : await prisma.emailCandidate.findUnique({
          where: {
            prospectId_normalizedEmail: {
              prospectId: input.prospectId,
              normalizedEmail: normalized,
            },
          },
        });
  if (candidate) {
    await prisma.emailCandidate.update({
      where: { id: candidate.id },
      data: { status: "PROMOTED", promotedEmailId: row.id },
    });
  }

  return { ok: true, emailId: row.id };
}

export async function promoteCandidate(
  candidateId: string,
  provenance?: ProspectEmailProvenance,
  session?: SessionUser,
) {
  const row = await prisma.emailCandidate.findUnique({
    where: { id: candidateId },
    include: { pattern: true },
  });
  if (!row) return { ok: false as const, error: "NOT_FOUND" };
  if (!(await candidateProspectVisible(session, row.prospectId))) {
    return { ok: false as const, error: "NOT_FOUND" };
  }
  return promoteCandidateByEmail({
    prospectId: row.prospectId,
    email: row.email,
    pattern: row.pattern?.pattern ?? "first.last",
    score: row.plausibility,
    candidateId: row.id,
    provenance:
      provenance ??
      (row.generationMethod === "PROVIDER_FINDER" ? "PROVIDER_FOUND" : "PATTERN_INFERRED"),
  });
}
