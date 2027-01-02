import type { SessionUser } from "@/lib/auth";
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
  session?: SessionUser,
) {
  const prospect = await prisma.prospect.findFirst({
    where: { id: prospectId, deletedAt: null },
    include: {
      emails: {
        select: { email: true, isPrimary: true },
        orderBy: { isPrimary: "desc" },
      },
      organization: {
        select: {
          id: true,
          name: true,
          domain: true,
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
  const orgDomain = prospect.organization?.domain?.trim().toLowerCase();
  if (orgDomain && !domains.includes(orgDomain)) domains = [orgDomain, ...domains];
  for (const row of prospect.emails) {
    const fromEmail = domainFromAddress(row.email);
    if (fromEmail && !domains.includes(fromEmail)) domains.push(fromEmail);
  }
  const websiteHost = hostFromWebsite(prospect.organization?.website);
  if (websiteHost && !domains.includes(websiteHost)) domains.push(websiteHost);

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
        session,
      })
    : [];

  const best =
    ranked.find((r) => r.label !== "Already saved" && !r.rejected && !r.takenBy) ??
    ranked[0] ??
    null;

  return {
    prospectId,
    organizationName: prospect.organization?.name ?? null,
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

function domainFromAddress(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 0) return "";
  return email.slice(at + 1).trim().toLowerCase();
}

function hostFromWebsite(website: string | null | undefined): string {
  const raw = website?.trim();
  if (!raw) return "";
  try {
    const url = raw.includes("://") ? new URL(raw) : new URL(`https://${raw}`);
    return url.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}