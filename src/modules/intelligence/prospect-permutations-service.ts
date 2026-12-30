import { prisma } from "@/lib/db";
import { getCurrentDomainsForOrganization } from "@/modules/organizations/domain-service";
import {
  extractMiddleFromFirst,
  generateAllPermutations,
  rankPermutationsForProspect,
} from "@/modules/intelligence/permutations";

export async function getProspectPermutationBundle(
  prospectId: string,
  domainOverride?: string,
  nameOverride?: { first?: string; middle?: string; last?: string },
) {
  const prospect = await prisma.prospect.findFirst({
    where: { id: prospectId, deletedAt: null },
    include: {
      organization: {
        select: {
          id: true,
          name: true,
          website: true,
          orgDomains: {
            where: { isCurrent: true },
            orderBy: { isPrimary: "desc" },
          },
        },
      },
    },
  });
  if (!prospect) return null;

  const split = extractMiddleFromFirst(
    nameOverride?.first ?? prospect.firstName,
  );
  const first = split.first || prospect.firstName;
  const middle =
    nameOverride?.middle?.trim() ||
    split.middle ||
    undefined;
  const last = nameOverride?.last ?? prospect.lastName;

  let domains = prospect.organization?.orgDomains.map((d) => d.domain) ?? [];
  if (!domains.length && prospect.organizationId) {
    domains = await getCurrentDomainsForOrganization(prospect.organizationId);
  }

  const domain =
    domainOverride?.trim().toLowerCase() ||
    domains[0] ||
    "";

  const raw = generateAllPermutations({ first, middle, last, domain });
  const ranked = domain
    ? await rankPermutationsForProspect({
        prospectId,
        organizationId: prospect.organizationId,
        domain,
        permutations: raw,
      })
    : [];

  const best = ranked[0] ?? null;

  return {
    prospectId,
    first,
    middle: middle ?? "",
    last,
    domain,
    domainOptions: domains,
    websiteHost: prospect.organization?.website ?? null,
    count: ranked.length,
    best,
    permutations: ranked,
  };
}