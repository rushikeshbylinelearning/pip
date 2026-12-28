import { z } from "zod";

export const nameInterpretationSchema = z.object({
  parts: z.object({
    first: z.string(),
    middle: z.string().nullable(),
    last: z.string(),
    particles: z.array(z.string()),
  }),
  variants: z
    .array(
      z.object({
        first: z.string(),
        last: z.string(),
        reason: z.string(),
      }),
    )
    .max(8),
  swapped: z.boolean(),
  explanation: z.string(),
  confidence: z.number().min(0).max(1),
});

export const conflictingEvidenceSchema = z.object({
  ranking: z
    .array(
      z.object({
        pattern: z.string(),
        score: z.number().min(0).max(1),
        reason: z.string(),
      }),
    )
    .min(1)
    .max(12),
  explanation: z.string(),
  confidence: z.number().min(0).max(1),
});

export const domainResolutionSchema = z.object({
  suggestedDomain: z.string(),
  reason: z.string(),
  confidence: z.number().min(0).max(1),
});

export const explainSchema = z.object({
  explanation: z.string().min(1).max(800),
});

export type NameInterpretation = z.infer<typeof nameInterpretationSchema>;
export type ConflictingEvidence = z.infer<typeof conflictingEvidenceSchema>;
export type DomainResolution = z.infer<typeof domainResolutionSchema>;
export type ExplainResult = z.infer<typeof explainSchema>;

export const SCHEMA_BY_PURPOSE = {
  NAME_INTERPRETATION: nameInterpretationSchema,
  CONFLICTING_EVIDENCE: conflictingEvidenceSchema,
  DOMAIN_RESOLUTION: domainResolutionSchema,
  EXPLAIN: explainSchema,
} as const;

export function jsonSchemaForPurpose(purpose: keyof typeof SCHEMA_BY_PURPOSE): Record<string, unknown> {
  if (purpose === "NAME_INTERPRETATION") {
    return {
      type: "object",
      additionalProperties: false,
      required: ["parts", "variants", "swapped", "explanation", "confidence"],
      properties: {
        parts: {
          type: "object",
          additionalProperties: false,
          required: ["first", "middle", "last", "particles"],
          properties: {
            first: { type: "string" },
            middle: { type: ["string", "null"] },
            last: { type: "string" },
            particles: { type: "array", items: { type: "string" } },
          },
        },
        variants: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["first", "last", "reason"],
            properties: {
              first: { type: "string" },
              last: { type: "string" },
              reason: { type: "string" },
            },
          },
        },
        swapped: { type: "boolean" },
        explanation: { type: "string" },
        confidence: { type: "number" },
      },
    };
  }
  if (purpose === "CONFLICTING_EVIDENCE") {
    return {
      type: "object",
      additionalProperties: false,
      required: ["ranking", "explanation", "confidence"],
      properties: {
        ranking: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["pattern", "score", "reason"],
            properties: {
              pattern: { type: "string" },
              score: { type: "number" },
              reason: { type: "string" },
            },
          },
        },
        explanation: { type: "string" },
        confidence: { type: "number" },
      },
    };
  }
  if (purpose === "DOMAIN_RESOLUTION") {
    return {
      type: "object",
      additionalProperties: false,
      required: ["suggestedDomain", "reason", "confidence"],
      properties: {
        suggestedDomain: { type: "string" },
        reason: { type: "string" },
        confidence: { type: "number" },
      },
    };
  }
  return {
    type: "object",
    additionalProperties: false,
    required: ["explanation"],
    properties: { explanation: { type: "string" } },
  };
}
