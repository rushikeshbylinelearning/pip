import { prisma } from "../src/lib/db";
import { normalizeName } from "../src/lib/normalize";

async function main() {
  const firstName =
    "i would welcome the opportunity to explore how our assessment and curriculum solutions could complement austin achieve public schools' priorities around student evaluation, learning support and academic growth.";
  const lastName = "rencher";
  const fullName = `${firstName} ${lastName}`.trim();
  await prisma.prospect.update({
    where: { id: "c86d0291-cd50-44c8-8185-85deb46a7893" },
    data: {
      firstName,
      lastName,
      fullName,
      normalizedFirst: normalizeName(firstName),
      normalizedLast: normalizeName(lastName),
      normalizedFullName: normalizeName(fullName),
    },
  });
  console.log("reverted rencher first name");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
