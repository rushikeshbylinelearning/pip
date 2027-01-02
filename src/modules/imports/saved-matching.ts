import { prisma } from "@/lib/db";

export async function savedMatchingNameForSignatures(
  signatures: Array<string | null | undefined>,
): Promise<string | null> {
  const unique = [...new Set(signatures.filter((s): s is string => Boolean(s)))];
  if (!unique.length) return null;
  const template = await prisma.mappingTemplate.findFirst({
    where: { headerSignature: { in: unique } },
    select: { name: true },
    orderBy: { updatedAt: "desc" },
  });
  return template?.name ?? null;
}
