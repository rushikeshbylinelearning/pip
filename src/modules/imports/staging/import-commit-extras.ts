import type { DbTransactionClient } from "@/lib/db";
import { normalizeLinkedin, normalizeName } from "@/lib/normalize";
import { ensureOrganizationWithIncoming } from "@/modules/organizations/resolve";
import {
  computeDedupKey,
  normalizeFullNameForDedup,
} from "@/modules/prospects/name-dedup";
import { channelToActivityType } from "@/modules/prospects/import-transforms";
import type { NormalizedProspectRow } from "./types";
import type { ActivityType } from "@prisma/client";

type Tx = DbTransactionClient;

const campaignCache = new Map<string, string>();

export function prospectCreateFromNormalized(
  incoming: NormalizedProspectRow,
  meta: {
    organizationId: string | null;
    importId: string;
    sourceFile: string | null;
    sourceSheet: string;
    sourceRow: number;
    assignedToId: string | null;
    raw: object;
  },
) {
  const firstName = incoming.firstName || incoming.fullName?.split(" ")[0] || "Unknown";
  const lastName =
    incoming.lastName || incoming.fullName?.split(" ").slice(1).join(" ") || "";

  return {
    firstName,
    lastName,
    fullName: incoming.fullName || `${firstName} ${lastName}`.trim(),
    normalizedFirst: normalizeName(firstName),
    normalizedLast: normalizeName(lastName),
    normalizedFullName: normalizeFullNameForDedup(
      normalizeName(firstName),
      normalizeName(lastName),
    ),
    dedupKey: computeDedupKey(normalizeName(firstName), normalizeName(lastName)),
    title: incoming.title,
    seniority: incoming.seniority,
    organizationId: meta.organizationId,
    schoolName: incoming.schoolName,
    linkedinUrl: incoming.linkedinUrl,
    normalizedLinkedin: incoming.linkedinUrl
      ? normalizeLinkedin(incoming.linkedinUrl)
      : null,
    linkedinLabel: incoming.linkedinLabel,
    location: incoming.location,
    city: incoming.city,
    address: incoming.address,
    country: incoming.country,
    visitType: incoming.visitType,
    isPublisher: incoming.isPublisher,
    isAttendee: incoming.isAttendee,
    detail1: incoming.detail1,
    detail2: incoming.detail2,
    initialChannel: incoming.initialChannel,
    outreachEmailAccount: incoming.outreachEmailAccount,
    sourceDate: incoming.sourceDate ? new Date(incoming.sourceDate) : null,
    customFields: (incoming.customFields ?? {}) as object,
    status: incoming.status,
    notes: incoming.notes,
    sourceFile: meta.sourceFile,
    sourceSheet: meta.sourceSheet,
    sourceRow: meta.sourceRow,
    raw: meta.raw,
    importId: meta.importId,
    assignedToId: meta.assignedToId,
  };
}

export { ensureOrganizationWithIncoming };

export async function linkCampaignAndActivity(
  tx: Tx,
  params: {
    incoming: NormalizedProspectRow;
    prospectId: string;
    importId: string;
    userId: string;
    sourceFile: string | null;
  },
) {
  const { incoming, prospectId, importId, userId, sourceFile } = params;
  let campaignId: string | null = null;

  if (incoming.campaignName) {
    const key = incoming.campaignName.toLowerCase();
    let id = campaignCache.get(key);
    if (!id) {
      let campaign = await tx.campaign.findFirst({
        where: { name: { equals: incoming.campaignName, mode: "insensitive" } },
      });
      if (!campaign) {
        campaign = await tx.campaign.create({
          data: { name: incoming.campaignName },
        });
      }
      id = campaign.id;
      campaignCache.set(key, id);
    }
    campaignId = id;
    await tx.campaignProspect.upsert({
      where: {
        campaignId_prospectId: { campaignId: id, prospectId },
      },
      create: { campaignId: id, prospectId },
      update: {},
    });
  }

  const hasOutreach =
    Boolean(incoming.initialChannel) ||
    Boolean(incoming.outreachEmailAccount) ||
    Boolean(incoming.sourceDate);

  if (!hasOutreach) return;

  const dup = await tx.activity.findFirst({
    where: { importId, prospectId },
  });
  if (dup) return;

  const type: ActivityType = incoming.initialChannel
    ? channelToActivityType(incoming.initialChannel)
    : "NOTE";

  const occurredAt = incoming.sourceDate
    ? new Date(incoming.sourceDate)
    : new Date();

  await tx.activity.create({
    data: {
      prospectId,
      userId,
      campaignId,
      importId,
      type,
      emailAccount: incoming.outreachEmailAccount,
      subject: `Imported from ${sourceFile ?? "import"}`,
      occurredAt,
    },
  });
}

export function buildProspectRaw(
  mappedRaw: Record<string, unknown>,
  incoming: NormalizedProspectRow,
): object {
  const base: Record<string, unknown> = { ...(incoming.extra ?? {}) };
  for (const [k, v] of Object.entries(mappedRaw)) {
    if (k === "extra") continue;
    if (typeof v === "string" && !base[k]) base[k] = v;
  }
  return base;
}

export function clearCampaignCache() {
  campaignCache.clear();
}