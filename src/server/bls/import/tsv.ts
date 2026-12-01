import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

export interface TsvRow {
  header: string[];
  fields: string[];
}

/**
 * Stream a BLS tab-separated file. The first line is the header. Fields are
 * trimmed (BLS pads values with spaces). Blank lines are skipped.
 */
export async function* readTsv(path: string): AsyncGenerator<TsvRow> {
  const rl = createInterface({
    input: createReadStream(path, { encoding: "utf8", highWaterMark: 1 << 20 }),
    crlfDelay: Infinity,
  });
  let header: string[] | null = null;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const fields = line.split("\t").map((f) => f.trim());
    if (!header) {
      header = fields.map((h) => h.toLowerCase());
      continue;
    }
    yield { header, fields };
  }
}

/** Read just the header row of a TSV file. */
export async function readHeader(path: string): Promise<string[]> {
  for await (const row of readTsv(path)) return row.header;
  // File with only a header: read it directly.
  const rl = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });
  for await (const line of rl) {
    rl.close();
    return line.split("\t").map((h) => h.trim().toLowerCase());
  }
  return [];
}

/** Parse a BLS numeric value; "-", blanks and other non-numbers become null. */
export function parseValue(raw: string): number | null {
  if (!raw || raw === "-") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
