/**
 * Inserts 1M synthetic prospects for grid load-testing (bypasses uploader).
 * Usage: npm run seed-synthetic -- [count]
 */
import { prisma } from "../src/lib/db";
import { normalizeName, normalizeOrgName } from "../src/lib/normalize";
import { randomUUID } from "node:crypto";

const ROW_COUNT = Number(process.argv[2] ?? 1_000_000);
const ORG_COUNT = 30_000;
const BATCH = 2000;

const FIRST = [
  "James",
  "Mary",
  "Robert",
  "Patricia",
  "John",
  "Jennifer",
  "Michael",
  "Linda",
  "William",
  "Elizabeth",
];
const LAST = [
  "Smith",
  "Johnson",
  "Williams",
  "Brown",
  "Jones",
  "Garcia",
  "Miller",
  "Davis",
  "Rodriguez",
  "Martinez",
];

function pick<T>(arr: T[], i: number): T {
  return arr[i % arr.length]!;
}

function emailFor(first: string, last: string, domain: string, i: number): string {
  const f = first.toLowerCase();
  const l = last.toLowerCase();
  const roll = i % 100;
  if (roll < 70) return `${f}.${l}@${domain}`;
  if (roll < 85) return `${f.slice(0, 1)}${l}@${domain}`;
  if (roll < 95) return `${f}@${domain}`;
  return `user${i}@${domain}`;
}

async function main() {
  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN", active: true },
  });
  if (!admin) {
    throw new Error("Create an admin user first (npm run create-admin)");
  }

  let synthImport = await prisma.import.findFirst({
    where: { name: "SYNTHETIC" },
  });
  if (!synthImport) {
    synthImport = await prisma.import.create({
      data: {
        name: "SYNTHETIC",
        createdById: admin.id,
        status: "COMPLETED",
        completedAt: new Date(),
        currentStage: "done",
        newCount: ROW_COUNT,
        totalRows: ROW_COUNT,
      },
    });
    console.log("Created import SYNTHETIC", synthImport.id);
  } else {
    console.log("Using existing SYNTHETIC import", synthImport.id);
  }

  const importId = synthImport.id;

  console.log("Ensuring organizations…");
  const orgIds: string[] = [];
  for (let start = 0; start < ORG_COUNT; start += BATCH) {
    const slice = Math.min(BATCH, ORG_COUNT - start);
    const data = Array.from({ length: slice }, (_, j) => {
      const idx = start + j;
      const domain = `synth-org-${idx.toString().padStart(5, "0")}.example.com`;
      const name = `Synthetic Org ${idx}`;
      return {
        id: randomUUID(),
        name,
        normalizedName: normalizeOrgName(name),
        domain,
      };
    });
    await prisma.organization.createMany({ data, skipDuplicates: true });
    orgIds.push(...data.map((d) => d.id));
  }

  const allOrgs = await prisma.organization.findMany({
    where: { domain: { startsWith: "synth-org-" } },
    select: { id: true, domain: true },
    orderBy: { domain: "asc" },
    take: ORG_COUNT,
  });

  console.log(`Inserting ${ROW_COUNT.toLocaleString()} prospects…`);
  const started = Date.now();

  for (let offset = 0; offset < ROW_COUNT; offset += BATCH) {
    const size = Math.min(BATCH, ROW_COUNT - offset);
    const prospects = [];
    const emails: {
      id: string;
      prospectId: string;
      email: string;
      normalizedEmail: string;
      source: "IMPORTED";
      isPrimary: boolean;
      importId: string;
    }[] = [];

    for (let j = 0; j < size; j++) {
      const i = offset + j;
      const first = pick(FIRST, i);
      const last = pick(LAST, i * 3);
      const org = allOrgs[i % allOrgs.length]!;
      const domain = org.domain!;
      const email = emailFor(first, last, domain, i);
      const id = randomUUID();
      const fullName = `${first} ${last}`;
      prospects.push({
        id,
        firstName: first,
        lastName: last,
        fullName,
        normalizedFirst: normalizeName(first),
        normalizedLast: normalizeName(last),
        title: "Account Executive",
        organizationId: org.id,
        status: "NEW" as const,
        importId,
        sourceFile: "seed-synthetic.ts",
        sourceSheet: "synthetic",
        sourceRow: i + 1,
      });
      emails.push({
        id: randomUUID(),
        prospectId: id,
        email,
        normalizedEmail: email.toLowerCase(),
        source: "IMPORTED",
        isPrimary: true,
        importId,
      });
    }

    await prisma.$transaction([
      prisma.prospect.createMany({ data: prospects }),
      prisma.prospectEmail.createMany({ data: emails }),
    ]);

    if ((offset + size) % 50_000 === 0 || offset + size === ROW_COUNT) {
      const elapsed = (Date.now() - started) / 1000;
      const rate = Math.round((offset + size) / elapsed);
      console.log(
        `  ${(offset + size).toLocaleString()} rows (${rate}/s)`,
      );
    }
  }

  await prisma.import.update({
    where: { id: importId },
    data: { newCount: ROW_COUNT, totalRows: ROW_COUNT, status: "COMPLETED" },
  });

  console.log("Done in", ((Date.now() - started) / 1000).toFixed(1), "s");
  console.log("Undo from Imports → SYNTHETIC when finished testing.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());