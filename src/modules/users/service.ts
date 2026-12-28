import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/db";
import type { UserRole } from "@prisma/client";

export async function listUsers() {
  return prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      canExport: true,
      createdAt: true,
    },
  });
}

export async function createUser(input: {
  email: string;
  name: string;
  password: string;
  role: UserRole;
}) {
  const passwordHash = await hashPassword(input.password);
  return prisma.user.create({
    data: {
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      passwordHash,
      role: input.role,
      active: true,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      createdAt: true,
    },
  });
}

export async function deactivateUser(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { active: false },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      canExport: true,
    },
  });
}

export async function setUserCanExport(userId: string, canExport: boolean) {
  return prisma.user.update({
    where: { id: userId },
    data: { canExport },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      canExport: true,
    },
  });
}