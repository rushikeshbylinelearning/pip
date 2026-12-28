import { prisma } from "@/lib/db";
import {
  DEFAULT_LIKELY_THRESHOLD,
  DEFAULT_POSSIBLE_THRESHOLD,
  DEFAULT_SCORING_WEIGHTS,
  type ScoringWeights,
} from "@/modules/intelligence/scoring";

export const SCORING_SETTING_KEY = "scoring";

export type ScoringSettings = {
  weights: ScoringWeights;
  likelyThreshold: number;
  possibleThreshold: number;
};

export function parseScoringSettings(value: unknown): ScoringSettings {
  const o = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const w = o.weights && typeof o.weights === "object" ? (o.weights as Record<string, unknown>) : {};
  return {
    weights: {
      pattern: num(w.pattern, DEFAULT_SCORING_WEIGHTS.pattern),
      domain: num(w.domain, DEFAULT_SCORING_WEIGHTS.domain),
      identity: num(w.identity, DEFAULT_SCORING_WEIGHTS.identity),
      evidence: num(w.evidence, DEFAULT_SCORING_WEIGHTS.evidence),
      ai: num(w.ai, DEFAULT_SCORING_WEIGHTS.ai),
    },
    likelyThreshold: num(o.likelyThreshold, DEFAULT_LIKELY_THRESHOLD),
    possibleThreshold: num(o.possibleThreshold, DEFAULT_POSSIBLE_THRESHOLD),
  };
}

function num(v: unknown, d: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : d;
}

export async function getScoringSettings(): Promise<ScoringSettings> {
  const row = await prisma.setting.findUnique({ where: { key: SCORING_SETTING_KEY } });
  return parseScoringSettings(row?.value);
}

export async function saveScoringSettings(
  patch: Partial<ScoringSettings> & { weights?: Partial<ScoringWeights> },
): Promise<ScoringSettings> {
  const current = await getScoringSettings();
  const next: ScoringSettings = {
    weights: { ...current.weights, ...patch.weights },
    likelyThreshold: patch.likelyThreshold ?? current.likelyThreshold,
    possibleThreshold: patch.possibleThreshold ?? current.possibleThreshold,
  };
  await prisma.setting.upsert({
    where: { key: SCORING_SETTING_KEY },
    create: { key: SCORING_SETTING_KEY, value: next },
    update: { value: next },
  });
  return next;
}
