import type { SessionUser } from "@/lib/auth";
import { isPaidEnrichmentEnabled } from "@/lib/feature-flags";
import { prisma } from "@/lib/db";
import { extractDomain, normalizeEmail } from "@/lib/normalize";
import { getPrimaryDomainForOrganization } from "@/modules/organizations/domain-service";
import { generateCandidates } from "@/modules/intelligence/candidates";
import { promoteCandidate, promoteCandidateByEmail } from "@/modules/intelligence/candidate-actions";
import { getEnrichmentSettings } from "@/modules/intelligence/enrichment-settings";
import { getEnrichmentBudgetSnapshot } from "@/modules/intelligence/enrichment-budget";
import {
  findWithFallback,
  orderedFinders,
  type FinderProvider,
} from "@/modules/intelligence/providers/finder";
import { runVerifyOnProspectEmail } from "@/modules/intelligence/verification-policy";
import { learnPatternsForOrgDebounced } from "@/modules/intelligence/learn-debounce";
import { prospectVisibilityWhere } from "@/modules/prospects/service";
import type { Prisma } from "@prisma/client";

export type EnrichResult = {
  ok: true;
  source: "existing" | "pattern" | "finder" | "none";
  email?: string;
  creditsUsed: number;
  message: string;
} | { ok: false; error: string };

export function nextEnrichStep(input: {
  hasValidConfirmed: boolean;
  hasActiveLikely: boolean;
  remainingBudget: number;
  skipFinders?: boolean;
}): "existing" | "pattern" | "none" | "budget" | "finder" {
  if (input.hasValidConfirmed) return "existing";
  if (input.hasActiveLikely) return "pattern";
  if (input.skipFinders) return "none";
  if (input.remainingBudget <= 0) return "budget";
  return "finder";
}

export async function enrichProspect(
  session: SessionUser,
  prospectId: string,
  options?: {
    finders?: FinderProvider[];
    skipFinders?: boolean;
    jobId?: string | null;
    forceFinders?: boolean;
  },
): Promise<EnrichResult> {
  const visibility = await prospectVisibilityWhere(session);
  const prospect = await prisma.prospect.findFirst({
    where: { id: prospectId, deletedAt: null, ...visibility },
    include: {
      emails: true,
      organization: { select: { id: true, name: true, domain: true } },
    },
  });
  if (!prospect) return { ok: false, error: "NOT_FOUND" };

  const confirmed = prospect.emails.find(
    (e) => e.status === "VALID" || e.status === "CONFIRMED",
  );
  if (confirmed) {
    return {
      ok: true,
      source: "existing",
      email: confirmed.email,
      creditsUsed: 0,
      message: "Already has a valid email",
    };
  }

  const settings = await getEnrichmentSettings();
  const domain =
    (prospect.organizationId
      ? await getPrimaryDomainForOrganization(prospect.organizationId)
      : null) ?? prospect.organization?.domain ?? null;

  if (domain) {
    const generated = await generateCandidates({
      first: prospect.firstName,
      last: prospect.lastName,
      domain,
      organizationId: prospect.organizationId ?? undefined,
      prospectId: prospect.id,
      session,
    });
    const pick = generated.find(
      (c) =>
        (c.label === "LIKELY" || c.label === "PROBABLE") &&
        !c.takenBy &&
        c.generationMethod !== "GLOBAL_FALLBACK" &&
        (c.patternConfidence?.sampleSize ?? 0) >= 1,
    );
    if (pick && !options?.forceFinders) {
      const promoted = pick.id
        ? await promoteCandidate(pick.id)
        : await promoteCandidateByEmail({
            prospectId: prospect.id,
            email: pick.email,
            pattern: pick.pattern,
            score: pick.plausibility,
          });
      if (!promoted.ok) return { ok: false, error: promoted.error };
      if (settings.verifyBeforeAccepting) {
        await runVerifyOnProspectEmail(session, promoted.emailId, {
          trigger: "user",
          jobId: options?.jobId,
        });
      }
      await logActivity(session.id, prospect.id, `Email enriched via pattern engine`);
      return {
        ok: true,
        source: "pattern",
        email: pick.email,
        creditsUsed: 0,
        message: "Free — from your data",
      };
    }
  }

  const paid = await isPaidEnrichmentEnabled();
  if (options?.skipFinders || !paid) {
    return { ok: true, source: "none", creditsUsed: 0, message: "No likely candidate" };
  }

  const budget = await getEnrichmentBudgetSnapshot(settings, session.id);
  if (budget.remaining <= 0) {
    return { ok: false, error: "BUDGET_EXCEEDED" };
  }

  const finders = options?.finders ?? orderedFinders(settings);
  if (!finders.length) {
    return { ok: true, source: "none", creditsUsed: 0, message: "No finder providers" };
  }

  const outcome = await findWithFallback(
    {
      first: prospect.firstName,
      last: prospect.lastName,
      domain: domain ?? undefined,
      company: prospect.organization?.name,
      linkedinUrl: settings.sendLinkedinUrl ? prospect.linkedinUrl ?? undefined : undefined,
    },
    finders,
  );

  if ("error" in outcome || !outcome.result.email) {
    await prisma.enrichmentAttempt.create({
      data: {
        prospectId: prospect.id,
        provider: finders[0]?.name ?? "none",
        found: false,
        costCredits: 0,
        requestedById: session.id,
        jobId: options?.jobId,
      },
    });
    return { ok: true, source: "none", creditsUsed: 0, message: "Not found" };
  }

  const finder = finders.find((f) => f.name === outcome.providerName) ?? finders[0]!;
  const cost = finder.chargesOnlyWhenFound ? finder.costPerFound : finder.costPerFound;
  await prisma.enrichmentAttempt.create({
    data: {
      prospectId: prospect.id,
      provider: outcome.providerName,
      found: true,
      email: outcome.result.email,
      costCredits: cost,
      requestedById: session.id,
      jobId: options?.jobId,
    },
  });

  const email = normalizeEmail(outcome.result.email);
  const orgDomainId = prospect.organizationId
    ? (
        await prisma.organizationDomain.findFirst({
          where: {
            organizationId: prospect.organizationId,
            domain: extractDomain(email) ?? "",
          },
          select: { id: true },
        })
      )?.id
    : null;

  const candidate = await prisma.emailCandidate.upsert({
    where: {
      prospectId_normalizedEmail: {
        prospectId: prospect.id,
        normalizedEmail: email,
      },
    },
    create: {
      prospectId: prospect.id,
      organizationId: prospect.organizationId,
      organizationDomainId: orgDomainId,
      email: outcome.result.email,
      normalizedEmail: email,
      generationMethod: "PROVIDER_FINDER",
      finderProvider: outcome.providerName,
      scores: {
        patternStrength: null,
        domainConfidence: null,
        identityMatch: 0.8,
        evidenceQuality: null,
        aiAssessment: null,
        verificationResult: null,
      } as Prisma.InputJsonValue,
      plausibility: Math.round(outcome.result.confidence ?? 70),
      label: (outcome.result.confidence ?? 70) >= 70 ? "LIKELY" : "POSSIBLE",
      whyText: `Found by ${outcome.providerName}`,
      evidenceRefs: [{ provider: outcome.providerName }],
      status: "PROPOSED",
    },
    update: {
      generationMethod: "PROVIDER_FINDER",
      finderProvider: outcome.providerName,
      status: "PROPOSED",
      whyText: `Found by ${outcome.providerName}`,
    },
  });

  const promoted = await promoteCandidate(candidate.id, "PROVIDER_FOUND");
  if (!promoted.ok) return { ok: false, error: promoted.error };

  await runVerifyOnProspectEmail(session, promoted.emailId, {
    trigger: "user",
    jobId: options?.jobId,
  });

  if (prospect.organizationId) {
    const pe = await prisma.prospectEmail.findUnique({ where: { id: promoted.emailId } });
    if (pe) {
      const patternRow = await prisma.emailPattern.findFirst({
        where: {
          organizationId: prospect.organizationId,
          domain: extractDomain(email) ?? "",
          pattern: pe.pattern ?? "first.last",
        },
      });
      if (patternRow) {
        await prisma.patternEvidence.create({
          data: {
            patternId: patternRow.id,
            prospectEmailId: pe.id,
            prospectId: prospect.id,
            localPart: email.split("@")[0] ?? "",
            weight: 1.5,
            observedAt: new Date(),
            source: "PROVIDER",
            isNegative: false,
          },
        });
        await learnPatternsForOrgDebounced(prospect.organizationId, "IMPORT");
      }
    }
  }

  await logActivity(
    session.id,
    prospect.id,
    `Email enriched via ${outcome.providerName}`,
  );

  return {
    ok: true,
    source: "finder",
    email: outcome.result.email,
    creditsUsed: cost,
    message: `Found by ${outcome.providerName}`,
  };
}

async function logActivity(userId: string, prospectId: string, body: string) {
  await prisma.activity.create({
    data: {
      prospectId,
      userId,
      type: "EMAIL_ENRICHED",
      body,
      occurredAt: new Date(),
    },
  });
}

export async function estimateEnrichCredits(
  prospectIds: string[],
): Promise<{
  total: number;
  freeExisting: number;
  freePattern: number;
  needProvider: number;
  maxCredits: number;
}> {
  const settings = await getEnrichmentSettings();
  const finders = orderedFinders(settings);
  const cost = finders[0]?.costPerFound ?? 1;
  let freeExisting = 0;
  let freePattern = 0;
  let needProvider = 0;

  for (const id of prospectIds) {
    const p = await prisma.prospect.findUnique({
      where: { id },
      include: { emails: { select: { status: true } } },
    });
    if (!p || p.deletedAt) continue;
    if (p.emails.some((e) => e.status === "VALID" || e.status === "CONFIRMED")) {
      freeExisting += 1;
      continue;
    }
    const domain = p.organizationId
      ? await getPrimaryDomainForOrganization(p.organizationId)
      : null;
    if (domain && p.organizationId) {
      const patterns = await prisma.emailPattern.findFirst({
        where: {
          organizationId: p.organizationId,
          domain,
          status: "ACTIVE",
        },
      });
      if (patterns) {
        freePattern += 1;
        continue;
      }
    }
    needProvider += 1;
  }

  return {
    total: prospectIds.length,
    freeExisting,
    freePattern,
    needProvider,
    maxCredits: needProvider * cost,
  };
}
