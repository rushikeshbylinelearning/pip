export type LlmUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
};

export type LlmCompleteInput = {
  system: string;
  user: string;
  jsonSchema: Record<string, unknown>;
  maxTokens: number;
};

export interface LlmProvider {
  readonly name: string;
  complete(input: LlmCompleteInput): Promise<{ json: unknown; usage: LlmUsage }>;
}

export type AiCallPurpose =
  | "NAME_INTERPRETATION"
  | "CONFLICTING_EVIDENCE"
  | "DOMAIN_RESOLUTION"
  | "EXPLAIN";

export const FORBIDDEN_PAYLOAD_KEYS = [
  "notes",
  "note",
  "body",
  "conversation",
  "customfields",
  "custom_fields",
  "phone",
  "phonenumber",
  "phone_number",
  "mobile",
  "raw",
  "detail1",
  "detail2",
  "activity",
] as const;
