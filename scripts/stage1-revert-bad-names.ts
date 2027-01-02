import { prisma } from "../src/lib/db";
import { normalizeName } from "../src/lib/normalize";

async function setName(id: string, firstName: string, lastName: string) {
  const fullName = `${firstName} ${lastName}`.trim();
  await prisma.prospect.update({
    where: { id },
    data: {
      firstName,
      lastName,
      fullName,
      normalizedFirst: normalizeName(firstName),
      normalizedLast: normalizeName(lastName),
      normalizedFullName: normalizeName(fullName),
    },
  });
}

async function main() {
  await setName("5859bc79-37dc-418e-b030-a0ed0fbb8c17", "judy", "jones");
  await setName("b9131758-b375-43ed-b818-b8bba4490b8f", "benjamin", "barkley");
  await setName("d84bfdba-7e78-44e4-8974-98a6aba9cd31", "sarah", "van oss");
  console.log("reverted 3 name repairs");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
