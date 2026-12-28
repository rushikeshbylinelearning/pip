export type ProspectVisibility = "ALL" | "ASSIGNED_ONLY";

const VISIBILITY_KEY = "visibility";

export async function getProspectVisibility(): Promise<ProspectVisibility> {
  const { prisma } = await import("@/lib/db");
  const row = await prisma.setting.findUnique({ where: { key: VISIBILITY_KEY } });
  const value = row?.value;
  if (value === "ASSIGNED_ONLY" || value === "ALL") {
    return value;
  }
  return "ALL";
}

export async function setProspectVisibility(
  visibility: ProspectVisibility,
): Promise<void> {
  const { prisma } = await import("@/lib/db");
  await prisma.setting.upsert({
    where: { key: VISIBILITY_KEY },
    create: { key: VISIBILITY_KEY, value: visibility },
    update: { value: visibility },
  });
}