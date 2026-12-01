/**
 * BLS period codes (ln.txt section 5):
 *   M01–M12  monthly
 *   M13      annual average of a monthly series
 *   A01      annual value of an annual-only series
 *   Q01–Q04  quarterly average
 */
export type Frequency = "monthly" | "quarterly" | "annual";

export interface ParsedPeriod {
  frequency: Frequency;
  /** 1–12 for monthly, 1–4 for quarterly, undefined for annual */
  index?: number;
}

export function parsePeriod(period: string): ParsedPeriod | null {
  const m = /^([MQA])(\d{2})$/.exec(period.trim());
  if (!m) return null;
  const n = Number(m[2]);
  if (m[1] === "M") {
    if (n >= 1 && n <= 12) return { frequency: "monthly", index: n };
    if (n === 13) return { frequency: "annual" };
    return null;
  }
  if (m[1] === "Q") return n >= 1 && n <= 4 ? { frequency: "quarterly", index: n } : null;
  return n === 1 ? { frequency: "annual" } : null;
}

/** Period codes stored for a frequency, for SQL `IN (...)` filters. */
export function periodsFor(frequency: Frequency): string[] {
  switch (frequency) {
    case "monthly":
      return Array.from({ length: 12 }, (_, i) => `M${String(i + 1).padStart(2, "0")}`);
    case "quarterly":
      return ["Q01", "Q02", "Q03", "Q04"];
    case "annual":
      return ["M13", "A01"];
  }
}

/** Human/ISO-ish label: 2020-04, 2020-Q2, 2020. */
export function formatPeriod(year: number, period: string): string {
  const p = parsePeriod(period);
  if (!p) return `${year} ${period}`;
  if (p.frequency === "monthly") return `${year}-${String(p.index).padStart(2, "0")}`;
  if (p.frequency === "quarterly") return `${year}-Q${p.index}`;
  return String(year);
}

/**
 * Sortable numeric key for (year, period): year*100 + sub, where sub is the
 * month (1–12), the quarter's last month (3, 6, 9, 12), or 13 for annual.
 */
export function periodKey(year: number, period: string): number {
  const p = parsePeriod(period);
  if (!p) return year * 100;
  if (p.frequency === "monthly") return year * 100 + p.index!;
  if (p.frequency === "quarterly") return year * 100 + p.index! * 3;
  return year * 100 + 13;
}

/**
 * Parse a user/model supplied bound: "YYYY", "YYYY-MM" or "YYYY-Qn".
 * `edge` decides where a bare year lands (start of year vs. after its annual value).
 */
export function boundKey(value: string, edge: "start" | "end"): number {
  const v = value.trim();
  let m = /^(\d{4})$/.exec(v);
  if (m) return Number(m[1]) * 100 + (edge === "start" ? 0 : 13);
  m = /^(\d{4})-(\d{1,2})$/.exec(v);
  if (m) {
    const month = Number(m[2]);
    if (month < 1 || month > 12) throw new Error(`Invalid month in "${value}"`);
    return Number(m[1]) * 100 + month;
  }
  m = /^(\d{4})-?Q([1-4])$/i.exec(v);
  if (m) {
    const q = Number(m[2]);
    return Number(m[1]) * 100 + (edge === "start" ? q * 3 - 2 : q * 3);
  }
  throw new Error(`Invalid date "${value}". Use YYYY, YYYY-MM or YYYY-Qn.`);
}
