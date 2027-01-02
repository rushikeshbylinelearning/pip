import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN" },
    select: { email: true, name: true, active: true, createdAt: true },
  });
  console.log(admins.length ? admins : "No admin users found.");
}

main().finally(() => prisma.$disconnect());