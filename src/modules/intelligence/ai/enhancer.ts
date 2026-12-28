import { normalizeEmail } from "@/lib/normalize";
import type {
  CandidateEnhancer,
  CandidateEnhancerContext,
  EmailCandidate,
} from "@/modules/intelligence/candidates";
import {
  generateLocalPart,
  PATTERN_TEMPLATES,
  type PatternTemplate,
} from "@/modules/intelligence/patterns";
import {
  computePlausibility,
  labelFromPlausibility,
} from "@/modules/intelligence/scoring";
import { getScoringSettings } from "@/modules/intelligence/scoring-settings";
import { getAiRuntime, invokeAi } from "./client";
import { anonymiseLocalPart } from "./minimise";
import { capAiSuggestedLabel, applyAdjacentReorder } from "./reorder";
import {
  conflictingEvidenceSchema,
  domainResolutionSchema,
  nameInterpretationSchema,
} from "./schemas";
import { detectAiTriggers } from "./triggers";

export const aiCandidateEnhancer: CandidateEnhancer = {
  async enhance(candidates, context) {
    try {
      return await enhanceInner(candidates, context);
    } catch {
      return candidates;
    }
  },
};

async function enhanceInner(
  candidates: EmailCandidate[],
  context: CandidateEnhancerContext,
): Promise<EmailCandidate[]> {
  if (!candidates.length) return candidates;
  const runtime = await getAiRuntime();
  if (!runtime) return candidates;

  const triggers = detectAiTriggers({
    first: context.first,
    last: context.last,
    conflicted: context.conflicted ?? false,
    patternStatuses: (context.domainPatterns ?? []).map((p) => p.status),
    currentDomains: context.domains ?? [
      {
        domain: context.domain,
        type: "PRIMARY_EMAIL",
        isCurrent: true,
        emailCount: 0,
      },
    ],
    websiteHost: context.websiteHost,
  });
  if (!triggers.length) return candidates;

  const scoring = await getScoringSettings();
  let next = candidates.map((c) => ({ ...c }));
  const notes: string[] = [];
  let influenced = false;

  if (triggers.includes("NAME_INTERPRETATION")) {
    const out = await invokeAi({
      runtime,
      purpose: "NAME_INTERPRETATION",
      schema: nameInterpretationSchema,
      payload: {
        first: context.first,
        last: context.last,
        organizationName: context.organizationName ?? null,
      },
    });
    if ("data" in out) {
      influenced = true;
      notes.push(out.data.explanation);
      const extra = variantsToCandidates(next, context, out.data.variants);
      next = mergeCandidates(next, extra);
      const conf = out.data.confidence;
      next = next.map((c) =>
        withAiScore(c, conf, out.data.explanation, scoring),
      );
    }
  }

  if (triggers.includes("CONFLICTING_EVIDENCE")) {
    const samples = (context.sampleLocalParts ?? []).slice(0, 10).map(anonymiseLocalPart);
    const out = await invokeAi({
      runtime,
      purpose: "CONFLICTING_EVIDENCE",
      schema: conflictingEvidenceSchema,
      payload: {
        domain: context.domain,
        organizationName: context.organizationName ?? null,
        patterns: (context.domainPatterns ?? []).map((p) => ({
          pattern: p.pattern,
          status: p.status,
          confidence: p.confidence,
          matchCount: p.matchCount,
          sampleSize: p.sampleSize,
        })),
        sampleLocalParts: samples,
      },
    });
    if ("data" in out) {
      influenced = true;
      notes.push(out.data.explanation);
      const order = out.data.ranking.map((r) => r.pattern);
      next = applyAdjacentReorder(next, emailsByPatternPref(next, order), (c) => c.email);
      const topScore = out.data.ranking[0]?.score ?? out.data.confidence;
      next = next.map((c) => withAiScore(c, topScore, out.data.explanation, scoring));
    }
  }

  if (triggers.includes("DOMAIN_RESOLUTION")) {
    const out = await invokeAi({
      runtime,
      purpose: "DOMAIN_RESOLUTION",
      schema: domainResolutionSchema,
      payload: {
        organizationName: context.organizationName ?? null,
        title: context.title ?? null,
        location: context.location ?? null,
        domains: context.domains ?? [],
        currentDomain: context.domain,
      },
    });
    if ("data" in out) {
      influenced = true;
      notes.push(out.data.reason);
      const suggested = out.data.suggestedDomain.trim().toLowerCase();
      if (suggested && suggested !== context.domain.toLowerCase()) {
        const extras = addressesOnDomain(context, suggested, next);
        next = mergeCandidates(next, extras);
      }
      next = next.map((c) => withAiScore(c, out.data.confidence, out.data.reason, scoring));
    }
  }

  if (!influenced) return candidates;

  const note = notes.filter(Boolean).join(" ");
  next = next.map((c) => {
    const labeled = capAiSuggestedLabel(c, scoring.possibleThreshold, scoring.likelyThreshold);
    return {
      ...labeled,
      aiNote: labeled.aiNote ?? note,
      aiInfluenced: true,
      whyText: labeled.aiInfluenced || true ? labeled.whyText : labeled.whyText,
    };
  });
  return next;
}

function withAiScore(
  c: EmailCandidate,
  ai: number,
  note: string,
  scoring: Awaited<ReturnType<typeof getScoringSettings>>,
): EmailCandidate {
  const scores = { ...c.scores, aiAssessment: ai };
  const verification = c.scores.verificationResult;
  const plausibility = computePlausibility(scores, scoring.weights);
  let label = labelFromPlausibility(
    plausibility,
    scoring.likelyThreshold,
    scoring.possibleThreshold,
  );
  if (c.takenBy) label = "LOW";
  return {
    ...c,
    scores,
    plausibility,
    score: plausibility,
    label,
    aiNote: note,
    aiInfluenced: true,
  };
  void verification;
}

function emailsByPatternPref(candidates: EmailCandidate[], patterns: string[]): string[] {
  const byPattern = new Map<string, string>();
  for (const c of candidates) {
    if (!byPattern.has(c.pattern)) byPattern.set(c.pattern, c.email);
  }
  const preferred: string[] = [];
  for (const p of patterns) {
    const email = byPattern.get(p);
    if (email) preferred.push(email);
  }
  for (const c of candidates) {
    if (!preferred.includes(c.email)) preferred.push(c.email);
  }
  return preferred;
}

function variantsToCandidates(
  existing: EmailCandidate[],
  context: CandidateEnhancerContext,
  variants: Array<{ first: string; last: string }>,
): EmailCandidate[] {
  const patterns = existing.slice(0, 4).map((c) => c.pattern);
  const list = patterns.length ? patterns : PATTERN_TEMPLATES.slice(0, 4);
  const out: EmailCandidate[] = [];
  const seen = new Set(existing.map((c) => normalizeEmail(c.email)));
  const proto = existing[0]!;
  for (const v of variants) {
    for (const pattern of list) {
      const email = normalizeEmail(
        `${generateLocalPart(pattern as PatternTemplate, { first: v.first, last: v.last })}@${context.domain}`,
      );
      if (seen.has(email)) continue;
      seen.add(email);
      out.push({
        ...proto,
        email,
        pattern: pattern as PatternTemplate,
        generationMethod: "AI_SUGGESTED",
        why: `AI name variant ${v.first} ${v.last}`,
        whyText: `AI name variant ${v.first} ${v.last}`,
        aiInfluenced: true,
        aiNote: `Name variant: ${v.first} ${v.last}`,
        id: undefined,
        takenBy: null,
      });
    }
  }
  return out;
}

function addressesOnDomain(
  context: CandidateEnhancerContext,
  domain: string,
  existing: EmailCandidate[],
): EmailCandidate[] {
  const proto = existing[0]!;
  const patterns = existing.slice(0, 3).map((c) => c.pattern);
  const seen = new Set(existing.map((c) => normalizeEmail(c.email)));
  const out: EmailCandidate[] = [];
  for (const pattern of patterns) {
    const email = normalizeEmail(
      `${generateLocalPart(pattern, { first: context.first, last: context.last })}@${domain}`,
    );
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({
      ...proto,
      email,
      pattern,
      generationMethod: "AI_SUGGESTED",
      why: `AI suggested domain ${domain}`,
      whyText: `AI suggested domain ${domain}`,
      aiInfluenced: true,
      aiNote: `Suggested domain ${domain}`,
      id: undefined,
    });
  }
  return out;
}

function mergeCandidates(base: EmailCandidate[], extra: EmailCandidate[]): EmailCandidate[] {
  const seen = new Set(base.map((c) => normalizeEmail(c.email)));
  const out = [...base];
  for (const c of extra) {
    const k = normalizeEmail(c.email);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}
