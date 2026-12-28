import type { FinderProvider } from "./types";
import { HunterFinderProvider } from "./hunter";
import { ProspeoFinderProvider } from "./prospeo";
import { DropcontactFinderProvider } from "./dropcontact";
import { MockFinderProvider } from "./mock";
import {
  decryptFinderKey,
  type EnrichmentSettings,
  type FinderId,
} from "@/modules/intelligence/enrichment-settings";
import {
  bucketFor,
  sharedCircuitBreaker,
} from "@/modules/intelligence/providers/verification/resilience";

export type { FinderProvider, FinderInput, FinderResult } from "./types";
export { MockFinderProvider } from "./mock";

export function buildFinder(
  id: FinderId,
  settings: EnrichmentSettings,
): FinderProvider | null {
  const cfg = settings.providers[id];
  if (!cfg.enabled) return null;
  const key = decryptFinderKey(settings, id);
  if (!key) return null;
  if (id === "hunter") return new HunterFinderProvider(key);
  if (id === "prospeo") return new ProspeoFinderProvider(key);
  return new DropcontactFinderProvider(key);
}

export function orderedFinders(
  settings: EnrichmentSettings,
  mock?: FinderProvider | null,
): FinderProvider[] {
  const list: FinderProvider[] = [];
  if (settings.useMockProvider) list.push(mock ?? new MockFinderProvider());
  for (const id of settings.order) {
    const p = buildFinder(id, settings);
    if (p) list.push(p);
  }
  return list;
}

export async function findWithFallback(
  input: import("./types").FinderInput,
  providers: FinderProvider[],
): Promise<{ result: import("./types").FinderResult; providerName: string } | { error: string }> {
  let last = "No finders configured";
  for (const provider of providers) {
    if (sharedCircuitBreaker.isOpen(provider.name)) {
      last = `${provider.name} circuit open`;
      continue;
    }
    const got = await bucketFor(`finder:${provider.name}`).take(8_000);
    if (!got) {
      last = `${provider.name} rate limited`;
      continue;
    }
    try {
      const result = await provider.find(input);
      sharedCircuitBreaker.recordSuccess(provider.name);
      if (result.email) return { result, providerName: provider.name };
      last = `${provider.name} no email`;
    } catch (err) {
      sharedCircuitBreaker.recordFailure(provider.name);
      last = err instanceof Error ? err.message : String(err);
    }
  }
  return { error: last };
}
