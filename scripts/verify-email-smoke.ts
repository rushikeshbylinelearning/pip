import { verifyEmail } from "../src/modules/intelligence/verify";

async function main() {
  const fake = await verifyEmail("jane@test-fake-pip-xyz.invalid");
  console.log("Fake domain:", fake.status, fake.stages.domainResolves, fake.stages.mx);

  const real = await verifyEmail("contact@google.com", { candidateScore: 80 });
  console.log("Real domain:", real.status, real.stages.mx);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});