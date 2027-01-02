import { PrismaClient, UserRole } from "@prisma/client";
import { hashPassword } from "../src/lib/password";
import { ROLE_KEYS } from "../src/lib/permissions";

const prisma = new PrismaClient();

async function main() {
  const email = process.argv[2];
  const name = process.argv[3];
  const password = process.argv[4];

  if (!email || !name || !password) {
    console.error("Usage: npm run create-admin -- <email> <name> <password>");
    process.exit(1);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const adminRole = await prisma.role.findUnique({
    where: { key: ROLE_KEYS.ADMIN },
    select: { id: true },
  });
  if (!adminRole) {
    console.error("Admin role is not seeded. Run database migrations first.");
    process.exit(1);
  }

  const user = await prisma.user.upsert({
    where: { email: normalizedEmail },
    create: {
      email: normalizedEmail,
      name: name.trim(),
      passwordHash,
      role: UserRole.ADMIN,
      roleId: adminRole.id,
      active: true,
      status: "ACTIVE",
      visibility: {
        create: {
          mode: "ALL",
          showUnassigned: false,
        },
      },
    },
    update: {
      name: name.trim(),
      passwordHash,
      role: UserRole.ADMIN,
      roleId: adminRole.id,
      active: true,
      status: "ACTIVE",
    },
  });

  console.log(`Admin user ready: ${user.email} (${user.id})`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
