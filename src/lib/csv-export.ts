export function escapeCsvCell(value: string): string {
  let v = value ?? "";
  if (/^[=+\-@]/.test(v)) {
    v = `'${v}`;
  }
  if (/[",\n\r]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

export function csvRow(cells: string[]): string {
  return cells.map((c) => escapeCsvCell(c)).join(",") + "\n";
}