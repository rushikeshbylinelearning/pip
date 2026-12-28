export function applyAdjacentReorder<T>(
  items: T[],
  preferredKeyOrder: string[],
  key: (item: T) => string,
): T[] {
  const pref = new Map(preferredKeyOrder.map((k, i) => [k, i]));
  const out = [...items];
  for (let i = 0; i < out.length - 1; i++) {
    const a = pref.get(key(out[i]!));
    const b = pref.get(key(out[i + 1]!));
    if (a == null || b == null) continue;
    if (b < a) {
      const tmp = out[i]!;
      out[i] = out[i + 1]!;
      out[i + 1] = tmp;
    }
  }
  return out;
}

export function capAiSuggestedLabel<T extends {
  generationMethod: string;
  label: string;
  plausibility: number;
  verificationStatus?: string | null;
}>(
  c: T,
  possibleThreshold: number,
  likelyThreshold: number,
): T {
  const verified =
    c.verificationStatus === "VALID" || c.verificationStatus === "CONFIRMED";
  if (c.generationMethod !== "AI_SUGGESTED" || verified) return c;
  if (c.label === "LIKELY" || c.plausibility >= likelyThreshold) {
    return {
      ...c,
      label: "POSSIBLE" as T["label"],
      plausibility: Math.min(c.plausibility, Math.max(possibleThreshold, likelyThreshold - 1)),
    };
  }
  return c;
}
