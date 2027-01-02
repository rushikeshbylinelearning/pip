import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { normalizeEmail, normalizeLinkedin, normalizeName } from "@/lib/normalize";
import { findOrCreateOrganization } from "@/modules/organizations/service";
import { prospectVisibilityWhere } from "@/modules/prospects/visibility";
import {
  computeDedupKey,
  normalizeFullNameForDedup,
} from "@/modules/prospects/name-dedup";
import { recordProspectAssignment } from "@/modules/prospects/assignment-service";
import {
  findProspectIdByIdentifier,
  upsertProspectIdentifier,
} from "@/modules/prospects/identifiers";

export type CreateProspectInput = {
  firstName: string;
  lastName: string;
  title?: string | null;
  organizationId?: string | null;
  newOrganizationName?: string | null;
  email?: string | null;
  linkedinUrl?: string | null;
};

export async function findCreateDuplicates(
  session: SessionUser,
  input: CreateProspectInput,
) {
  const visibility = await prospectVisibilityWhere(session);
  const matches: { id: string; fullName: string; reason: string }[] = [];

  if (input.email?.trim()) {
    const emailId = await findProspectIdByIdentifier(
      "EMAIL",
      normalizeEmail(input.email),
    );
    if (emailId) {
      const visible = await prisma.prospect.findFirst({
        where: { id: emailId, deletedAt: null, ...visibility },
        select: { id: true, fullName: true },
      });
      if (visible) {
        matches.push({ ...visible, reason: "Same email" });
      } else {
        matches.push({
          id: "hidden",
          fullName: "another prospect",
          reason: "Same email",
        });
      }
    }
  }

  if (input.linkedinUrl?.trim()) {
    const linkedin = normalizeLinkedin(input.linkedinUrl);
    if (linkedin) {
      const linkedinId = await findProspectIdByIdentifier("LINKEDIN", linkedin);
      if (linkedinId) {
        const visible = await prisma.prospect.findFirst({
          where: { id: linkedinId, deletedAt: null, ...visibility },
          select: { id: true, fullName: true },
        });
        if (visible) matches.push({ ...visible, reason: "Same LinkedIn" });
        else {
          matches.push({
            id: "hidden",
            fullName: "another prospect",
            reason: "Same LinkedIn",
          });
        }
      }
    }
  }

  const dedupKey = computeDedupKey(
    normalizeName(input.firstName),
    normalizeName(input.lastName),
  );
  if (dedupKey) {
    const nameMatches = await prisma.prospect.findMany({
      where: {
        deletedAt: null,
        dedupKey,
        ...(input.organizationId ? { organizationId: input.organizationId } : {}),
      },
      select: { id: true, fullName: true },
      take: 5,
    });
    for (const row of nameMatches) {
      const visible = await prisma.prospect.findFirst({
        where: { id: row.id, ...visibility },
        select: { id: true },
      });
      matches.push({
        id: visible ? row.id : "hidden",
        fullName: visible ? row.fullName : "another prospect",
        reason: "Same name",
      });
    }
  }

  return matches;
}

export async function createProspect(
  session: SessionUser,
  input: CreateProspectInput,
) {
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  let organizationId = input.organizationId ?? null;
  if (!organizationId && input.newOrganizationName?.trim()) {
    const org = await findOrCreateOrganization(input.newOrganizationName.trim());
    organizationId = org.id;
  }

  const prospect = await prisma.$transaction(async (tx) => {
    const created = await tx.prospect.create({
      data: {
        firstName,
        lastName,
        fullName: `${firstName} ${lastName}`.trim(),
        normalizedFirst: normalizeName(firstName),
        normalizedLast: normalizeName(lastName),
        normalizedFullName: normalizeFullNameForDedup(firstName, lastName),
        dedupKey: computeDedupKey(normalizeName(firstName), normalizeName(lastName)),
        title: input.title?.trim() || null,
        organizationId,
        linkedinUrl: input.linkedinUrl?.trim() || null,
        normalizedLinkedin: input.linkedinUrl
          ? normalizeLinkedin(input.linkedinUrl)
          : null,
        assignedToId: session.id,
        status: "NEW",
      },
    });

    if (input.email?.trim()) {
      await tx.prospectEmail.create({
        data: {
          prospectId: created.id,
          email: input.email.trim(),
          normalizedEmail: normalizeEmail(input.email),
          status: "UNVERIFIED",
          source: "GENERATED",
        },
      });
      await upsertProspectIdentifier(tx, {
        prospectId: created.id,
        type: "EMAIL",
        value: input.email.trim(),
        normalizedValue: normalizeEmail(input.email),
        source: "manual",
      });
    }

    if (input.linkedinUrl?.trim()) {
      const normalized = normalizeLinkedin(input.linkedinUrl);
      if (normalized) {
        await upsertProspectIdentifier(tx, {
          prospectId: created.id,
          type: "LINKEDIN",
          value: input.linkedinUrl.trim(),
          normalizedValue: normalized,
          source: "manual",
        });
      }
    }

    await recordProspectAssignment(tx, {
      prospectId: created.id,
      assignedToId: session.id,
      assignedById: session.id,
      reason: "MANUAL",
    });

    return created;
  });

  return prospect;
}
