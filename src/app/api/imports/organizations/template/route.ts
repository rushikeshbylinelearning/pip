import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import ExcelJS from "exceljs";
import { NextResponse } from "next/server";

export async function GET() {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Organizations");
  ws.addRow([
    "Company Name",
    "Domain",
    "Email",
    "Website",
    "Industry",
    "Company Size",
    "Country",
    "City",
    "Address",
    "Parent Company",
    "Other Names",
    "Type",
  ]);
  ws.addRow([
    "Deira International School",
    "disdubai.ae",
    "info@disdubai.ae",
    "https://www.disdubai.ae",
    "Education",
    "500-1000",
    "UAE",
    "Dubai",
    "",
    "",
    "DIS",
    "School",
  ]);

  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="organizations-import-template.xlsx"',
    },
  });
}