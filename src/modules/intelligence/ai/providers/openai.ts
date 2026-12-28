import { estimateCostUsd } from "../cost";
import type { LlmCompleteInput, LlmProvider, LlmUsage } from "../types";

export class OpenAiLlmProvider implements LlmProvider {
  readonly name: string;

  constructor(
    private readonly opts: {
      apiKey: string;
      model: string;
      baseUrl?: string;
      timeoutMs: number;
      name?: string;
    },
  ) {
    this.name = opts.name ?? "openai";
  }

  async complete(input: LlmCompleteInput): Promise<{ json: unknown; usage: LlmUsage }> {
    const base = (this.opts.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.opts.timeoutMs);
    try {
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.opts.apiKey}`,
          "Content-Type": "application/json",
        },
        signal: ctrl.signal,
        body: JSON.stringify({
          model: this.opts.model,
          max_tokens: input.maxTokens,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.user },
          ],
        }),
      });
      if (!res.ok) {
        throw new Error(`OpenAI HTTP ${res.status}`);
      }
      const body = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      const text = body.choices?.[0]?.message?.content ?? "";
      const json = parseJsonLoose(text);
      const prompt = body.usage?.prompt_tokens ?? 0;
      const completion = body.usage?.completion_tokens ?? 0;
      const usage: LlmUsage = {
        promptTokens: prompt,
        completionTokens: completion,
        totalTokens: body.usage?.total_tokens ?? prompt + completion,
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

export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fence?.[1]?.trim() ?? trimmed;
  return JSON.parse(raw);
}
