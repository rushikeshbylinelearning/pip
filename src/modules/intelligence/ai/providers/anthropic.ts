import { estimateCostUsd } from "../cost";
import { parseJsonLoose } from "./openai";
import type { LlmCompleteInput, LlmProvider, LlmUsage } from "../types";

export class AnthropicLlmProvider implements LlmProvider {
  readonly name = "anthropic";

  constructor(
    private readonly opts: {
      apiKey: string;
      model: string;
      timeoutMs: number;
    },
  ) {}

  async complete(input: LlmCompleteInput): Promise<{ json: unknown; usage: LlmUsage }> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.opts.timeoutMs);
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": this.opts.apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        signal: ctrl.signal,
        body: JSON.stringify({
          model: this.opts.model,
          max_tokens: input.maxTokens,
          system: `${input.system}\nRespond with JSON only matching the schema.`,
          messages: [{ role: "user", content: input.user }],
        }),
      });
      if (!res.ok) {
        throw new Error(`Anthropic HTTP ${res.status}`);
      }
      const body = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = body.content?.find((c) => c.type === "text")?.text ?? "";
      const json = parseJsonLoose(text);
      const prompt = body.usage?.input_tokens ?? 0;
      const completion = body.usage?.output_tokens ?? 0;
      const usage: LlmUsage = {
        promptTokens: prompt,
        completionTokens: completion,
        totalTokens: prompt + completion,
        costUsd: estimateCostUsd(this.name, prompt, completion),
      };
      return { json, usage };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error("AI timeout");
      }
      throw err;
    } finally {
      clearTimeout(t);
    }
  }
}
