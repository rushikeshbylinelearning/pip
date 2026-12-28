import {
  decryptAiKey,
  type AiSettings,
} from "@/modules/intelligence/ai-settings";
import { AnthropicLlmProvider } from "./anthropic";
import { MockLlmProvider } from "./mock";
import { OpenAiLlmProvider } from "./openai";
import type { LlmProvider } from "../types";

export function createLlmProvider(settings: AiSettings): LlmProvider {
  if (settings.useMockProvider) {
    return new MockLlmProvider();
  }
  const key = decryptAiKey(settings);
  const timeout = settings.requestTimeoutMs;
  if (settings.provider === "anthropic") {
    return new AnthropicLlmProvider({ apiKey: key, model: settings.model, timeoutMs: timeout });
  }
  if (settings.provider === "openai_compatible") {
    return new OpenAiLlmProvider({
      apiKey: key,
      model: settings.model,
      baseUrl: settings.baseUrl || "http://127.0.0.1:11434/v1",
      timeoutMs: timeout,
      name: "openai_compatible",
    });
  }
  return new OpenAiLlmProvider({
    apiKey: key,
    model: settings.model,
    timeoutMs: timeout,
  });
}

export { MockLlmProvider, AnthropicLlmProvider, OpenAiLlmProvider };
