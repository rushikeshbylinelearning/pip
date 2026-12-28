import { prisma } from "@/lib/db";
import { normalizeLinkedin } from "@/lib/normalize";
import { getDedupWeights } from "@/modules/prospects/dedup-settings";
import {
  scoreProspectPair,
  type ProspectDedupProfile,
} from "@/modules/prospects/dedup";
import { computeDedupKey } from "@/modules/prospects/name-dedup";
import type { NormalizedProspectRow } from "./types";
import { activeProspectWhere } from "@/modules/prospects/active-prospect";

export async function runFuzzyImportDedup(importId: string): Promise<void> {
  const weights = await getDedupWeights();
  const rows = await prisma.importStagingRow.findMany({
    where: { importId, status: "NEW" },
    orderBy: { rowNumber: "asc" },
    take: 5000,
  });

  for (const row of rows) {
    const norm = row.normalized as NormalizedProspectRow;
    const first = norm.firstName ?? "";
    const last = norm.lastName ?? "";
    const dedupKey = computeDedupKey(first.toLowerCase(), last.toLowerCase());
    const orgKey = row.normOrgKey;

    const candidates = await findFuzzyCandidates({
      dedupKey,
      orgKey,
    });

    const incoming = stagingToProfile(norm, row.normLinkedin, row.normEmail);
    let best: { id: string; score: number; reasons: unknown } | null = null;

    for (const c of candidates) {
      const result = scoreProspectPair(incoming, c, weights);
      if (result.band === "ignore") continue;
      if (!best || result.score > best.score) {
        best = { id: c.id!, score: result.score, reasons: result.reasons };
      }
    }

    if (!best || best.score < weights.possibleThreshold) continue;

    await prisma.importStagingRow.update({
      where: { id: row.id },
      data: {
        status: "POSSIBLE_DUPLICATE",
        matchProspectId: best.id,
        matchReason: "fuzzy",
        conflicts: {
          fuzzyScore: best.score,
          reasons: best.reasons,
        } as object,
      },
    });
  }
}

function stagingToProfile(
  norm: NormalizedProspectRow,
  normLinkedin: string | null,
  normEmail: string | null,
): ProspectDedupProfile {
  return {
    normalizedFirst: (norm.firstName ?? "").toLowerCase(),
    normalizedLast: (norm.lastName ?? "").toLowerCase(),
    organizationName: norm.organization ?? null,
    linkedinUrls: [
      normLinkedin ?? (norm.linkedinUrl ? normalizeLinkedin(norm.linkedinUrl) : null),
    ].filter((x): x is string => !!x),
    emails: [normEmail ?? norm.email?.toLowerCase() ?? ""].filter(Boolean),
    city: norm.city ?? null,
    country: norm.country ?? null,
    title: norm.title ?? null,
  };
}

async function findFuzzyCandidates(input: {
  dedupKey: string | null;
  orgKey: string | null;
}): Promise<ProspectDedupProfile[]> {
  const or: object[] = [];
  if (input.dedupKey) or.push({ dedupKey: input.dedupKey });
  if (input.orgKey) {
    const org = await prisma.organization.findFirst({
      where: { normalizedName: input.orgKey },
      select: { id: true },
    });
    if (org) or.push({ organizationId: org.id });
  }

  if (!or.length) return [];

  const prospects = await prisma.prospect.findMany({
    where: {
      ...activeProspectWhere,
      OR: or,
    },
    take: 50,
    include: {
      organization: { select: { name: true } },
      emails: { take: 5, select: { email: true, normalizedEmail: true } },
      identifiers: { where: { type: "LINKEDIN" }, take: 3 },
    },
  });

  return prospects.map((p) => ({
    id: p.id,
    normalizedFirst: p.normalizedFirst,
    normalizedLast: p.normalizedLast,
    organizationId: p.organizationId,
    organizationName: p.organization?.name ?? null,
    linkedinUrls: [
      ...(p.normalizedLinkedin ? [p.normalizedLinkedin] : []),
      ...p.identifiers.map((i) => i.normalizedValue),
    ],
    emails: p.emails.map((e) => e.normalizedEmail),
    city: p.city,
    country: p.country,
    title: p.title,
  }));
}