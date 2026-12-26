// Reading a supplier's list: a CSV file, or cells copied straight from Excel
// (which arrive tab-separated).

export interface ImportedLine {
  name: string;
  quantity: number;
  unitCost: number;
}

function split(line: string, separator: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') cell += line[++i];
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === separator) {
      cells.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

/** "1,200.50" and "KSh 40" are both numbers in a supplier's sheet. */
const number = (value = "") => Number(value.replace(/ksh|,|\s/gi, "") || NaN);

export function parseSupplierList(text: string): { lines: ImportedLine[]; skipped: number } | { error: string } {
  const rows = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/).filter((r) => r.trim());
  if (rows.length < 2) return { error: "Include a header row and at least one medicine." };
  const separator = rows[0].includes("\t") ? "\t" : ",";
  const headers = split(rows[0], separator).map((h) => h.toLowerCase());
  const nameAt = headers.findIndex((h) => /name|medicine|item|description|product/.test(h));
  const quantityAt = headers.findIndex((h) => /qty|quantity|units/.test(h));
  const costAt = headers.findIndex((h) => /cost|price|buying|rate/.test(h) && !/selling|retail|total/.test(h));
  if (nameAt === -1 || quantityAt === -1 || costAt === -1) {
    return { error: "The first row needs headings for the medicine name, quantity and cost." };
  }

  const lines: ImportedLine[] = [];
  let skipped = 0;
  for (const row of rows.slice(1)) {
    const cells = split(row, separator);
    const line = { name: cells[nameAt] ?? "", quantity: Math.round(number(cells[quantityAt])), unitCost: number(cells[costAt]) };
    if (line.name && line.quantity >= 1 && line.unitCost >= 0) lines.push(line);
    else skipped++;
  }
  return lines.length ? { lines, skipped } : { error: "No row had a name, a quantity and a cost." };
}
