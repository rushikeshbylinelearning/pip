import { prisma } from "../src/lib/db";
import {
  extractMiddleFromFirst,
  generateAllPermutations,
  rankPermutationsForProspect,
} from "../src/modules/intelligence/permutations";
import { getProspectPermutationBundle } from "../src/modules/intelligence/prospect-permutations-service";

async function rankProspect(id: string) {
  const bundle = await getProspectPermutationBundle(id);
  if (!bundle) return null;
  return {
    id,
    name: `${bundle.first} ${bundle.last}`,
    domain: bundle.domain,
    saved: bundle.permutations
      .filter((p) => p.label === "Already saved")
      .map((p) => p.email),
    top: bundle.permutations
      .filter((p) => p.label !== "Already saved")
      .slice(0, 5)
      .map((p) => ({
        email: p.email,
        label: p.label,
        score: p.score,
      })),
    hyphen: bundle.permutations
      .filter((p) => p.email.includes("-"))
      .slice(0, 6)
      .map((p) => ({ email: p.email, label: p.label })),
  };
}

async function main() {
  const ids = [
    "f6d25644-528d-4c45-9bb1-6da4f1a13cae",
    "44497b4d-ebcc-412a-a484-5aeee9f1a49a",
    "3c286524-f796-430b-a2a0-9e2477ea62be",
  ];
  for (const id of ids) {
    console.log(JSON.stringify(await rankProspect(id), null, 2));
  }

  const split = extractMiddleFromFirst("john");
  const raw = generateAllPermutations({
    first: split.first,
    last: "green-otero",
    domain: "austinisd.org",
  });
  const ranked = await rankPermutationsForProspect({
    prospectId: "f6d25644-528d-4c45-9bb1-6da4f1a13cae",
    organizationId: (
      await prisma.prospect.findUnique({
        where: { id: "f6d25644-528d-4c45-9bb1-6da4f1a13cae" },
        select: { organizationId: true },
      })
    )?.organizationId,
    domain: "austinisd.org",
    permutations: raw,
  });
  console.log(
    "GREEN_OTERO_HAS",
    ranked.some((r) => r.email === "john.green-otero@austinisd.org"),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
