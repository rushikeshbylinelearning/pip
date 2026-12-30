import { normalizeOrgName } from "@/lib/normalize";
import type { MappingChoice } from "@/modules/prospects/import";
import {
  MAPPING_EXTRA,
  MAPPING_IGNORE,
  isCustomMappingChoice,
} from "@/modules/prospects/import";
import {
  applyMappingToRow,
  unwrapSpreadsheetCellValue,
} from "@/modules/imports/staging/normalize-row";
import type { ImportStagingRowStatus } from "@prisma/client";
import {
  classifyEmailForOrg,
  domainFromEmailValue,
  parseDomainList,
  websiteDomain,
} from "./domain-values";

export type NormalizedOrgImportRow = {
  name?: string;
  domains: Array<{ domain: string; kind: "email" | "website" | "column" }>;
  email?: string;
  website?: string;
  industry?: string;
  sizeRange?: string;
  country?: string;
  city?: string;
  address?: string;
  parentName?: string;
  aliases: string[];
  orgType?: string;
  notes?: string;
  genericEmails: string[];
  warnings: string[];
  extra?: Record<string, string>;
};

export function applyOrgMappingToRow(
  headers: string[],
  cells: string[],
  mapping: Record<string, MappingChoice>,
): Record<string, string> {
  const raw: Record<string, string> = {};
  const extra: Record<string, string> = {};

  headers.forEach((header, i) => {
    const choice = mapping[header] ?? MAPPING_EXTRA;
    const value = unwrapSpreadsheetCellValue(cells[i]);
    if (!value) return;
    if (choice === MAPPING_IGNORE) return;
    if (choice === MAPPING_EXTRA) {
      extra[header] = value;
      return;
    }
    if (isCustomMappingChoice(choice)) {
      raw[choice] = value;
      return;
    }
    raw[choice] = value;
  });

  if (Object.keys(extra).length) {
    raw.extra = JSON.stringify(extra);
  }
  return raw;
}

export function buildNormalizedOrgRow(mapped: Record<string, string>): {
  normalized: NormalizedOrgImportRow;
  normDomainKey: string | null;
  normOrgKey: string | null;
  status: ImportStagingRowStatus;
  errors: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const normalized: NormalizedOrgImportRow = {
    domains: [],
    aliases: [],
    genericEmails: [],
    warnings: [],
  };

  const name = mapped["org.organization"]?.trim();
  if (name) normalized.name = name;

  if (mapped["org.domain"]) {
    for (const d of parseDomainList(mapped["org.domain"])) {
      normalized.domains.push({ domain: d, kind: "column" });
    }
  }
  if (mapped["org.additionalDomains"]) {
    for (const d of parseDomainList(mapped["org.additionalDomains"])) {
      normalized.domains.push({ domain: d, kind: "column" });
    }
  }

  if (mapped["org.email"]) {
    const email = mapped["org.email"].trim();
    normalized.email = email;
    const { domain, personalWebmail } = domainFromEmailValue(email);
    if (personalWebmail) {
      warnings.push("Personal email domain ignored");
    } else if (domain) {
      normalized.domains.push({ domain, kind: "email" });
    }
    const kind = classifyEmailForOrg(email);
    if (kind.kind === "role") {
      normalized.genericEmails.push(email);
    } else if (kind.kind === "personal") {
      warnings.push(
        "Looks like a person's email — import it as a prospect if you want it in the database",
      );
    }
  }

  if (mapped["org.website"]) {
    normalized.website = mapped["org.website"].trim();
    const wd = websiteDomain(normalized.website);
    if (wd) {
      const emailDomains = new Set(
        normalized.domains.filter((x) => x.kind === "email").map((x) => x.domain),
      );
      if (!emailDomains.has(wd)) {
        normalized.domains.push({ domain: wd, kind: "website" });
      } else if (emailDomains.has(wd)) {
        /* same domain from email + website — one entry is enough */
      }
    }
  }

  if (mapped["org.aliases"]) {
    normalized.aliases = mapped["org.aliases"]
      .split(/[;|]/)
      .map((a) => a.trim())
      .filter(Boolean);
  }
  if (mapped["org.parent"]) normalized.parentName = mapped["org.parent"].trim();
  if (mapped["org.industry"]) normalized.industry = mapped["org.industry"].trim();
  if (mapped["org.sizeRange"]) normalized.sizeRange = mapped["org.sizeRange"].trim();
  if (mapped["org.country"]) normalized.country = mapped["org.country"].trim();
  if (mapped["org.city"]) normalized.city = mapped["org.city"].trim();
  if (mapped["org.address"]) normalized.address = mapped["org.address"].trim();
  if (mapped["org.type"]) normalized.orgType = mapped["org.type"].trim();
  if (mapped.notes) normalized.notes = mapped.notes.trim();
  if (mapped.extra) {
    try {
      normalized.extra = JSON.parse(mapped.extra) as Record<string, string>;
    } catch {
      normalized.extra = { extra: mapped.extra };
    }
  }

  const uniqueDomains = new Map<string, (typeof normalized.domains)[0]>();
  for (const d of normalized.domains) {
    uniqueDomains.set(d.domain, d);
  }
  normalized.domains = [...uniqueDomains.values()];
  normalized.warnings = warnings;

  const hasIdentity =
    Boolean(normalized.name) ||
    normalized.domains.length > 0 ||
    Boolean(normalized.website);

  if (!hasIdentity) {
    errors.push("Row needs organization name, domain, email, or website");
    return {
      normalized,
      normDomainKey: null,
      normOrgKey: null,
      status: "SKIPPED",
      errors,
    };
  }

  const normDomainKey = normalized.domains[0]?.domain ?? null;
  const normOrgKey = normalized.name
    ? normalizeOrgName(normalized.name)
    : normDomainKey;

  return {
    normalized,
    normDomainKey,
    normOrgKey,
    status: "VALID",
    errors: errors.length ? errors : [],
  };
}

/** Re-export for tests that build from headers directly. */
export { applyMappingToRow };