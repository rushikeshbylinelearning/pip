/**
 * Generates synthetic import test files (1M rows) as CSV and XLSX.
 * Usage: npm run make-test-file -- [rowCount] [outDir]
 */
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";

const ROW_COUNT = Number(process.argv[2] ?? 1_000_000);
const OUT_DIR = process.argv[3]
  ? path.resolve(process.argv[3])
  : path.join(process.cwd(), "data", "generated");

const ORG_COUNT = 30_000;
const FIRST = [
  "James",
  "Mary",
  "Robert",
  "Patricia",
  "John",
  "Jennifer",
  "Michael",
  "Linda",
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
];

function pick<T>(arr: T[], i: number): T {
  return arr[i % arr.length]!;
}

function orgDomain(i: number): string {
  const slug = `org${(i % ORG_COUNT).toString().padStart(5, "0")}`;
  return `${slug}.example.com`;
}

function rowAt(i: number, messyHeader: boolean): string[] {
  if (i % 97 === 0) {
    return ["", "", "", "", ""];
  }
  const first = pick(FIRST, i);
  const last = pick(LAST, i * 7);
  const orgIdx = i % ORG_COUNT;
  const domain = orgDomain(orgIdx);
  const company = `Acme ${orgIdx}`;

  let email: string;
  const r = i % 100;
  if (r < 70) {
    email = `${first}.${last}@${domain}`.toLowerCase();
  } else if (r < 80) {
    email = `not-an-email-${i}`;
  } else if (r < 85) {
    email = `${first}${last}@gmail.com`.toLowerCase();
  } else {
    email = `${first}.${last}@${domain}`.toLowerCase();
  }

  if (i % 5000 === 1 && i > 1) {
    email = `${first}.${last}@${domain}`.toLowerCase();
  }

  const linkedin =
    i % 11 === 0
      ? `https://www.linkedin.com/in/${first}-${last}-${i % 10000}`
      : i % 13 === 0
        ? `https://example.com/in/${first}`
        : "";

  if (messyHeader) {
    return [first, last, email, company, linkedin, "VP Sales"];
  }
  return [first, last, email, company, linkedin, "VP Sales"];
}

async function writeCsv(filePath: string) {
  const ws = createWriteStream(filePath, { encoding: "utf-8" });
  const messyEvery = Math.floor(ROW_COUNT / 10);
  ws.write("first_name,last_name,email,company,linkedin_url,title\n");

  for (let i = 0; i < ROW_COUNT; i++) {
    const messy = i > 0 && i % messyEvery === 0;
    if (messy) {
      ws.write("fname,lname,mail,org,li,job\n");
    }
    const cells = rowAt(i, messy);
    ws.write(
      cells.map((c) => (/,|\n|"/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",") +
        "\n",
    );
    if (i % 100_000 === 0) {
      await new Promise<void>((resolve) => ws.once("drain", resolve));
    }
  }
  await new Promise<void>((resolve, reject) => {
    ws.end(() => resolve());
    ws.on("error", reject);
  });
}

async function writeXlsx(filePath: string) {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: filePath,
    useStyles: false,
    useSharedStrings: false,
  });
  const sheet = workbook.addWorksheet("Contacts");
  sheet.addRow([
    "first_name",
    "last_name",
    "email",
    "company",
    "linkedin_url",
    "title",
  ]).commit();

  const messyEvery = Math.floor(ROW_COUNT / 10);
  for (let i = 0; i < ROW_COUNT; i++) {
    const messy = i > 0 && i % messyEvery === 0;
    if (messy) {
      sheet
        .addRow(["fname", "lname", "mail", "org", "li", "job"])
        .commit();
    }
    sheet.addRow(rowAt(i, messy)).commit();
  }

  await workbook.commit();
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const csvPath = path.join(OUT_DIR, `import-test-${ROW_COUNT}.csv`);
  const xlsxPath = path.join(OUT_DIR, `import-test-${ROW_COUNT}.xlsx`);

  console.log(`Writing ${ROW_COUNT} rows to ${csvPath}…`);
  await writeCsv(csvPath);
  console.log(`Writing ${ROW_COUNT} rows to ${xlsxPath}…`);
  await writeXlsx(xlsxPath);
  console.log("Done.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});