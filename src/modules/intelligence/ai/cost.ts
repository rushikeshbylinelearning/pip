export function estimateCostUsd(
  provider: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const rates = ratesFor(provider);
  return (
    (promptTokens / 1_000_000) * rates.inputPerMillion +
    (completionTokens / 1_000_000) * rates.outputPerMillion
  );
}

function ratesFor(provider: string): { inputPerMillion: number; outputPerMillion: number } {
  const p = provider.toLowerCase();
  if (p.includes("anthropic") || p.includes("claude")) {
    return { inputPerMillion: 3, outputPerMillion: 15 };
  }
  if (p.includes("mock")) {
    return { inputPerMillion: 0, outputPerMillion: 0 };
  }
  return { inputPerMillion: 0.15, outputPerMillion: 0.6 };
}

export const AVG_TOKENS_PER_CALL = 800;
export const AVG_OUTPUT_TOKENS = 250;

export function estimateCallCostUsd(provider: string): number {
  return estimateCostUsd(provider, AVG_TOKENS_PER_CALL, AVG_OUTPUT_TOKENS);
}
