import { prisma } from "@/lib/db";
import { normalizeEmail } from "@/lib/normalize";
import { getProspectPermutationBundle } from "@/modules/intelligence/prospect-permutations-service";

/** Bulk enrich: persist top-ranked permutation as PROPOSED candidate (no auto-promote). */
export async function saveTopPermutationCandidate(prospectId: string): Promise<boolean> {
  const bundle = await getProspectPermutationBundle(prospectId);
  const best = bundle?.best;
  if (!best || best.label === "Taken by other" || best.savedOnProspect) return false;

  const prospect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: { organizationId: true },
  });
  if (!prospect) return false;

  const email = normalizeEmail(best.email);
  await prisma.emailCandidate.upsert({
    where: {
      prospectId_normalizedEmail: { prospectId, normalizedEmail: email },
    },
    create: {
      prospectId,
      organizationId: prospect.organizationId,
      email: best.email,
      normalizedEmail: email,
      generationMethod: "PATTERN",
      scores: {},
      plausibility: best.label === "Most likely" ? 85 : 60,
      label: best.label === "Most likely" ? "LIKELY" : "POSSIBLE",
      whyText: best.labelDetail ?? best.label,
      evidenceRefs: [],
      status: "PROPOSED",
    },
    update: {
      status: "PROPOSED",
      whyText: best.labelDetail ?? best.label,
    },
  });
  return true;
}