import type { VerificationProvider } from "./types";
import { HunterProvider } from "./hunter";
import { ZeroBounceProvider } from "./zerobounce";
import { NeverBounceProvider } from "./neverbounce";
import { MockProvider } from "./mock";
import {
  decryptProviderKey,
  type ProviderId,
  type VerificationSettings,
} from "@/modules/intelligence/verification-settings";
import {
  bucketFor,
  sharedCircuitBreaker,
  type CircuitBreaker,
} from "./resilience";

export type { VerificationProvider } from "./types";
export { mapHunterStatus } from "./hunter";
export { mapZeroBounceStatus } from "./zerobounce";
export { mapNeverBounceStatus } from "./neverbounce";
export { MockProvider } from "./mock";

export function buildProvider(
  id: ProviderId,
  settings: VerificationSettings,
): VerificationProvider | null {
  const cfg = settings.providers[id];
  if (!cfg.enabled) return null;
  const key = decryptProviderKey(settings, id);
  if (!key) return null;
  if (id === "hunter") return new HunterProvider(key);
  if (id === "zerobounce") return new ZeroBounceProvider(key);
  return new NeverBounceProvider(key);
}

export function orderedProviders(
  settings: VerificationSettings,
  mock?: VerificationProvider | null,
): VerificationProvider[] {
  const list: VerificationProvider[] = [];
  if (settings.useMockProvider) {
    list.push(mock ?? new MockProvider());
  }
  for (const id of settings.order) {
    const p = buildProvider(id, settings);
    if (p) list.push(p);
  }
  return list;
}

export async function verifyWithFallback(
  email: string,
  providers: VerificationProvider[],
  options?: { breaker?: CircuitBreaker },
): Promise<{
  result: import("@/modules/intelligence/verification-types").NormalizedVerificationResult;
  providerName: string;
} | { error: string; lastUnknown?: boolean }> {
  const breaker = options?.breaker ?? sharedCircuitBreaker;
  let sawUnknown = false;
  let lastError = "No providers configured";

  for (const provider of providers) {
    if (breaker.isOpen(provider.name)) {
      lastError = `${provider.name} circuit open`;
      continue;
    }
    const bucket = bucketFor(provider.name);
    const got = await bucket.take(8_000);
    if (!got) {
      lastError = `${provider.name} rate limited`;
      continue;
    }
    try {
      const result = await provider.verify(email);
      breaker.recordSuccess(provider.name);
      if (result.status === "UNKNOWN") {
        sawUnknown = true;
        lastError = `${provider.name} returned UNKNOWN`;
        continue;
      }
      return { result, providerName: provider.name };
    } catch (err) {
      breaker.recordFailure(provider.name);
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { error: lastError, lastUnknown: sawUnknown };
}
